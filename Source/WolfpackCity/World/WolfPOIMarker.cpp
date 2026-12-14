#include "World/WolfPOIMarker.h"
#include "World/WolfPOISubsystem.h"
#include "UI/WolfHUD.h"
#include "WolfpackCity.h"
#include "Components/SphereComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Components/TextRenderComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "Engine/GameInstance.h"
#include "EngineUtils.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "TimerManager.h"
#include "UObject/ConstructorHelpers.h"

bool AWolfPOIMarker::bDebugVisible = false;

AWolfPOIMarker::AWolfPOIMarker()
{
	PrimaryActorTick.bCanEverTick = false;

	InteractionSphere = CreateDefaultSubobject<USphereComponent>(TEXT("InteractionSphere"));
	InteractionSphere->InitSphereRadius(250.f);
	InteractionSphere->SetCollisionProfileName(TEXT("OverlapAllDynamic"));
	InteractionSphere->SetGenerateOverlapEvents(false);
	RootComponent = InteractionSphere;

	Beam = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Beam"));
	Beam->SetupAttachment(RootComponent);
	Beam->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Beam->SetCastShadow(false);
	Beam->SetHiddenInGame(true);
	// Engine cylinder is 100 cm tall, pivot at the centre: 0.4 m wide, 60 m tall beam standing on the ground.
	Beam->SetRelativeScale3D(FVector(0.4f, 0.4f, 60.f));
	Beam->SetRelativeLocation(FVector(0.f, 0.f, 3000.f));
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cylinder(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	if (Cylinder.Succeeded())
	{
		Beam->SetStaticMesh(Cylinder.Object);
	}

	Label = CreateDefaultSubobject<UTextRenderComponent>(TEXT("Label"));
	Label->SetupAttachment(RootComponent);
	Label->SetRelativeLocation(FVector(0.f, 0.f, 6200.f));
	Label->SetHorizontalAlignment(EHTA_Center);
	Label->SetWorldSize(400.f);
	Label->SetTextRenderColor(FColor(204, 0, 0));
	Label->SetHiddenInGame(true);
}

void AWolfPOIMarker::OnConstruction(const FTransform& Transform)
{
	Super::OnConstruction(Transform);
	Label->SetText(FText::FromString(POI.Data.DisplayName.IsEmpty() ? POIId.ToString() : POI.Data.DisplayName));
}

void AWolfPOIMarker::BeginPlay()
{
	Super::BeginPlay();
	RefreshPOI();
	SetDebugVisible(bDebugVisible);
	if (bSnapToGround)
	{
		GetWorldTimerManager().SetTimer(SnapTimer, this, &AWolfPOIMarker::TrySnap, 0.5f, true, 0.1f);
	}
}

void AWolfPOIMarker::RefreshPOI()
{
	if (const UGameInstance* GI = GetGameInstance())
	{
		if (const UWolfPOISubsystem* POIs = GI->GetSubsystem<UWolfPOISubsystem>())
		{
			FWolfPOI Found;
			if (POIs->FindPOI(POIId.ToString(), Found))
			{
				POI = Found;
				// The actor stands at the spawn point (where the player reads the plaque);
				// the debug beam marks the landmark itself, for checking alignment with the tiles.
				const FVector Anchor = POIs->GetAnchorLocation(POI);
				const FVector Here = GetActorLocation();
				Beam->SetWorldLocation(FVector(Anchor.X, Anchor.Y, Here.Z + 3000.0));
				Label->SetWorldLocation(FVector(Anchor.X, Anchor.Y, Here.Z + 6200.0));
			}
		}
	}
	Label->SetText(FText::FromString(POI.Data.DisplayName.IsEmpty() ? POIId.ToString() : POI.Data.DisplayName));
}

void AWolfPOIMarker::TrySnap()
{
	// Trace down from 500 m above; stop at the first blocking surface that is not a pawn.
	const FVector Loc = GetActorLocation();
	FHitResult Hit;
	FCollisionQueryParams Params(SCENE_QUERY_STAT(WolfPOISnap), true, this);
	const bool bHit = GetWorld()->LineTraceSingleByChannel(Hit, Loc + FVector(0, 0, 50000), Loc - FVector(0, 0, 50000), ECC_Visibility, Params);
	if (bHit && !Cast<APawn>(Hit.GetActor()))
	{
		GroundZ = Hit.ImpactPoint.Z;
		bGrounded = true;
		SetActorLocation(FVector(Loc.X, Loc.Y, GroundZ + 100.0));
		// Keep refining for a while: higher-detail tiles replace coarse ones as they stream in.
		if (++SnapAttempts > 20)
		{
			GetWorldTimerManager().ClearTimer(SnapTimer);
		}
	}
	else if (++SnapAttempts > 120)
	{
		GetWorldTimerManager().ClearTimer(SnapTimer);
	}
}

bool AWolfPOIMarker::GetGroundZ(double& OutZ) const
{
	OutZ = GroundZ;
	return bGrounded;
}

void AWolfPOIMarker::SetDebugVisible(bool bVisible)
{
	Beam->SetHiddenInGame(!bVisible);
	Label->SetHiddenInGame(!bVisible);
}

void AWolfPOIMarker::SetAllDebugVisible(UWorld* World, bool bVisible)
{
	bDebugVisible = bVisible;
	if (!World)
	{
		return;
	}
	for (TActorIterator<AWolfPOIMarker> It(World); It; ++It)
	{
		It->SetDebugVisible(bVisible);
	}
}

FText AWolfPOIMarker::GetInteractionPrompt_Implementation() const
{
	return FText::Format(NSLOCTEXT("Wolf", "ReadPlaque", "Read plaque: {0}"),
		FText::FromString(POI.Data.DisplayName.IsEmpty() ? POIId.ToString() : POI.Data.DisplayName));
}

void AWolfPOIMarker::Interact_Implementation(APawn* InstigatorPawn)
{
	const APlayerController* PC = InstigatorPawn ? Cast<APlayerController>(InstigatorPawn->GetController()) : nullptr;
	if (AWolfHUD* HUD = PC ? PC->GetHUD<AWolfHUD>() : nullptr)
	{
		FString Body = POI.Data.Notes;
		if (!POI.Data.Area.IsEmpty())
		{
			Body = FString::Printf(TEXT("%s\n\n%s"), *POI.Data.Area, *Body);
		}
		HUD->ShowPlaque(POI.Data.DisplayName.IsEmpty() ? POIId.ToString() : POI.Data.DisplayName, Body);
	}
}
