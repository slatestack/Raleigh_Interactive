#include "Core/WolfGameMode.h"
#include "Core/WolfGameInstance.h"
#include "Core/WolfProjectSettings.h"
#include "Core/WolfSaveGame.h"
#include "Player/WolfCharacter.h"
#include "Player/WolfPlayerController.h"
#include "UI/WolfHUD.h"
#include "World/WolfGeoLibrary.h"
#include "World/WolfPOIMarker.h"
#include "World/WolfPOISubsystem.h"
#include "WolfpackCity.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerStart.h"
#include "TimerManager.h"

AWolfGameMode::AWolfGameMode()
{
	DefaultPawnClass = AWolfCharacter::StaticClass();
	PlayerControllerClass = AWolfPlayerController::StaticClass();
	HUDClass = AWolfHUD::StaticClass();
}

void AWolfGameMode::InitGame(const FString& MapName, const FString& Options, FString& ErrorMessage)
{
	Super::InitGame(MapName, Options, ErrorMessage);

	const UWolfProjectSettings* Settings = GetDefault<UWolfProjectSettings>();
	if (!Settings->PlayerCharacterClass.IsNull())
	{
		if (UClass* Loaded = Settings->PlayerCharacterClass.TryLoadClass<AWolfCharacter>())
		{
			DefaultPawnClass = Loaded;
		}
		else
		{
			UE_LOG(LogWolf, Log, TEXT("%s not found; using AWolfCharacter (create BP_WolfCharacter in Phase 2)."), *Settings->PlayerCharacterClass.ToString());
		}
	}

	// Level actors exist now: make C++ geo maths agree with the level's CesiumGeoreference.
	UWolfGeoLibrary::SyncOriginFromWorld(this);
}

void AWolfGameMode::StartPlay()
{
	Super::StartPlay();
	if (GetDefault<UWolfProjectSettings>()->bAutoSpawnPOIMarkers)
	{
		SpawnMissingPOIMarkers();
	}
	const float Interval = GetDefault<UWolfProjectSettings>()->AutosaveIntervalSeconds;
	if (Interval > 0.f)
	{
		GetWorldTimerManager().SetTimer(AutosaveTimer, this, &AWolfGameMode::Autosave, Interval, true, Interval);
	}
	if (GetDefault<UWolfProjectSettings>()->bRestoreLastPosition)
	{
		if (UWolfGameInstance* GI = GetGameInstance<UWolfGameInstance>())
		{
			GI->RestoreProgress(true, true);
		}
	}
}

void AWolfGameMode::RestartPlayer(AController* NewPlayer)
{
	// A PlayerStart in the level wins; otherwise start at the default POI.
	bool bHasPlayerStart = false;
	for (TActorIterator<APlayerStart> It(GetWorld()); It; ++It)
	{
		bHasPlayerStart = true;
		break;
	}
	if (bHasPlayerStart || !NewPlayer)
	{
		Super::RestartPlayer(NewPlayer);
		return;
	}
	const UWolfPOISubsystem* POIs = GetGameInstance()->GetSubsystem<UWolfPOISubsystem>();
	FWolfPOI POI;
	if (POIs && POIs->FindPOI(GetDefault<UWolfProjectSettings>()->DefaultSpawnPOI, POI))
	{
		bool bHasElevation = false;
		const FVector Feet = POIs->GetSpawnLocation(POI, bHasElevation);
		const FTransform Spawn(FRotator(0.f, POIs->GetSpawnYaw(POI), 0.f), Feet + FVector(0, 0, 100));
		UE_LOG(LogWolf, Log, TEXT("No PlayerStart: spawning at POI '%s'"), *POI.Id.ToString());
		RestartPlayerAtTransform(NewPlayer, Spawn);
		return;
	}
	UE_LOG(LogWolf, Warning, TEXT("No PlayerStart and no POI '%s': spawning at the origin."), *GetDefault<UWolfProjectSettings>()->DefaultSpawnPOI);
	RestartPlayerAtTransform(NewPlayer, FTransform(FVector(0, 0, 200)));
}

int32 AWolfGameMode::SpawnMissingPOIMarkers()
{
	UWorld* World = GetWorld();
	const UWolfPOISubsystem* POIs = GetGameInstance()->GetSubsystem<UWolfPOISubsystem>();
	if (!World || !POIs)
	{
		return 0;
	}
	TSet<FName> Existing;
	for (TActorIterator<AWolfPOIMarker> It(World); It; ++It)
	{
		Existing.Add(It->POIId);
	}
	int32 Spawned = 0;
	for (const FWolfPOI& P : POIs->GetPOIs())
	{
		if (Existing.Contains(P.Id))
		{
			continue;
		}
		bool bHasElevation = false;
		const FVector Loc = POIs->GetSpawnLocation(P, bHasElevation);
		FActorSpawnParameters Params;
		Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
		Params.bDeferConstruction = true;
		if (AWolfPOIMarker* Marker = World->SpawnActor<AWolfPOIMarker>(AWolfPOIMarker::StaticClass(), Loc + FVector(0, 0, 100), FRotator(0.f, POIs->GetSpawnYaw(P), 0.f), Params))
		{
			Marker->POIId = P.Id;
			Marker->FinishSpawning(FTransform(FRotator(0.f, POIs->GetSpawnYaw(P), 0.f), Loc + FVector(0, 0, 100)));
			++Spawned;
		}
	}
	UE_LOG(LogWolf, Log, TEXT("Spawned %d runtime POI markers (%d already in the level)"), Spawned, Existing.Num());
	return Spawned;
}

void AWolfGameMode::Autosave()
{
	if (UWolfGameInstance* GI = GetGameInstance<UWolfGameInstance>())
	{
		GI->SaveProgress();
	}
}

void AWolfGameMode::EndPlay(const EEndPlayReason::Type EndPlayReason)
{
	Autosave();
	Super::EndPlay(EndPlayReason);
}
