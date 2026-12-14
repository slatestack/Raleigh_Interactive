#include "Core/WolfGameInstance.h"
#include "Core/WolfSaveGame.h"
#include "Environment/WolfEnvironmentSubsystem.h"
#include "Player/WolfCharacter.h"
#include "Player/WolfPlayerController.h"
#include "World/WolfGeoLibrary.h"
#include "WolfpackCity.h"
#include "Components/CapsuleComponent.h"
#include "Kismet/GameplayStatics.h"

const FString UWolfGameInstance::SaveSlot = TEXT("WolfpackCity");

bool UWolfGameInstance::SaveProgress()
{
	UWorld* World = GetWorld();
	const AWolfPlayerController* PC = World ? Cast<AWolfPlayerController>(World->GetFirstPlayerController()) : nullptr;
	const AWolfCharacter* C = PC ? PC->GetWolfCharacter() : nullptr;
	UWolfSaveGame* Save = Cast<UWolfSaveGame>(UGameplayStatics::CreateSaveGameObject(UWolfSaveGame::StaticClass()));
	if (!Save)
	{
		return false;
	}
	// Do not save mid-air, mid-teleport or while flying: keep the last good spot instead.
	if (C && !C->IsFlyMode() && !C->IsSearchingForGround())
	{
		const FVector Feet = C->GetLastSafeLocation() - FVector(0, 0, C->GetCapsuleComponent()->GetScaledCapsuleHalfHeight());
		const FVector Geo = UWolfGeoLibrary::UnrealToGeodetic(Feet);
		Save->bHasPosition = true;
		Save->Longitude = Geo.X;
		Save->Latitude = Geo.Y;
		Save->Height = Geo.Z;
		Save->Heading = static_cast<float>(UWolfGeoLibrary::YawToHeading(C->GetActorRotation().Yaw));
	}
	else if (const UWolfSaveGame* Previous = LoadProgress())
	{
		Save->bHasPosition = Previous->bHasPosition;
		Save->Latitude = Previous->Latitude;
		Save->Longitude = Previous->Longitude;
		Save->Height = Previous->Height;
		Save->Heading = Previous->Heading;
	}
	if (const UWolfEnvironmentSubsystem* Env = World ? World->GetSubsystem<UWolfEnvironmentSubsystem>() : nullptr)
	{
		Save->TimeOfDay = Env->GetTimeOfDay();
		Save->TimeScale = Env->GetTimeScale();
		Save->Weather = static_cast<uint8>(Env->GetWeather());
	}
	Save->SavedAtUtc = FDateTime::UtcNow();
	return UGameplayStatics::SaveGameToSlot(Save, SaveSlot, 0);
}

UWolfSaveGame* UWolfGameInstance::LoadProgress() const
{
	if (!UGameplayStatics::DoesSaveGameExist(SaveSlot, 0))
	{
		return nullptr;
	}
	return Cast<UWolfSaveGame>(UGameplayStatics::LoadGameFromSlot(SaveSlot, 0));
}

bool UWolfGameInstance::RestoreProgress(bool bPosition, bool bEnvironment)
{
	const UWolfSaveGame* Save = LoadProgress();
	UWorld* World = GetWorld();
	if (!Save || !World)
	{
		return false;
	}
	if (bPosition && Save->bHasPosition)
	{
		AWolfPlayerController* PC = Cast<AWolfPlayerController>(World->GetFirstPlayerController());
		if (AWolfCharacter* C = PC ? PC->GetWolfCharacter() : nullptr)
		{
			const FVector Loc = UWolfGeoLibrary::GeodeticToUnreal(Save->Latitude, Save->Longitude, Save->Height);
			C->TeleportToLocation(Loc, static_cast<float>(UWolfGeoLibrary::HeadingToYaw(Save->Heading)), true, true);
		}
	}
	if (bEnvironment)
	{
		if (UWolfEnvironmentSubsystem* Env = World->GetSubsystem<UWolfEnvironmentSubsystem>())
		{
			Env->SetTimeOfDay(Save->TimeOfDay);
			Env->SetTimeScale(Save->TimeScale);
			Env->SetWeather(static_cast<EWolfWeather>(FMath::Min<uint8>(Save->Weather, static_cast<uint8>(EWolfWeather::Count) - 1)), 0.f);
		}
	}
	return true;
}
