#include "Player/WolfCharacter.h"
#include "Player/WolfMovementSettings.h"
#include "World/WolfInteractable.h"
#include "UI/WolfHUD.h"
#include "WolfpackCity.h"
#include "Animation/AnimInstance.h"
#include "Animation/AnimMontage.h"
#include "Camera/CameraComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/StaticMesh.h"
#include "Engine/OverlapResult.h"
#include "Engine/World.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/SpringArmComponent.h"

namespace
{
	constexpr uint8 WolfCustomMove_Vault = 1;

	FVector Bezier(const FVector& A, const FVector& C, const FVector& B, float T)
	{
		const float U = 1.f - T;
		return A * (U * U) + C * (2.f * U * T) + B * (T * T);
	}

	void Toast(const AWolfCharacter* Character, const FString& Message)
	{
		const APlayerController* PC = Character ? Cast<APlayerController>(Character->GetController()) : nullptr;
		if (AWolfHUD* HUD = PC ? PC->GetHUD<AWolfHUD>() : nullptr)
		{
			HUD->ShowMessage(Message);
		}
	}
}

AWolfCharacter::AWolfCharacter(const FObjectInitializer& ObjectInitializer)
	: Super(ObjectInitializer)
{
	PrimaryActorTick.bCanEverTick = true;

	const UWolfMovementSettings* Defaults = GetDefault<UWolfMovementSettings>();
	GetCapsuleComponent()->InitCapsuleSize(Defaults->CapsuleRadius, Defaults->CapsuleHalfHeight);

	bUseControllerRotationPitch = false;
	bUseControllerRotationYaw = false;
	bUseControllerRotationRoll = false;

	UCharacterMovementComponent* Move = GetCharacterMovement();
	Move->bOrientRotationToMovement = true;
	Move->bUseControllerDesiredRotation = false;
	Move->GetNavAgentPropertiesRef().bCanCrouch = true;
	Move->bCanWalkOffLedgesWhenCrouching = true;

	CameraBoom = CreateDefaultSubobject<USpringArmComponent>(TEXT("CameraBoom"));
	CameraBoom->SetupAttachment(RootComponent);
	CameraBoom->bUsePawnControlRotation = true;
	CameraBoom->bEnableCameraLag = true;
	CameraBoom->bDoCollisionTest = true;
	CameraBoom->ProbeChannel = ECC_Camera;
	CameraBoom->SetRelativeLocation(FVector(0.f, 0.f, 40.f));

	FollowCamera = CreateDefaultSubobject<UCameraComponent>(TEXT("FollowCamera"));
	FollowCamera->SetupAttachment(CameraBoom, USpringArmComponent::SocketName);
	FollowCamera->bUsePawnControlRotation = false;

	// Template mannequin orientation; BP_WolfCharacter assigns the Game Animation Sample mesh.
	GetMesh()->SetRelativeLocationAndRotation(FVector(0.f, 0.f, -Defaults->CapsuleHalfHeight), FRotator(0.f, -90.f, 0.f));

	ApplyTuning();
}

const UWolfMovementSettings* AWolfCharacter::GetTuning() const
{
	return MovementSettings ? MovementSettings.Get() : GetDefault<UWolfMovementSettings>();
}

void AWolfCharacter::ApplyTuning()
{
	const UWolfMovementSettings* T = GetTuning();

	GetCapsuleComponent()->SetCapsuleSize(T->CapsuleRadius, T->CapsuleHalfHeight);

	UCharacterMovementComponent* Move = GetCharacterMovement();
	Move->MaxWalkSpeed = T->JogSpeed;
	Move->MaxWalkSpeedCrouched = T->CrouchSpeed;
	Move->MaxAcceleration = T->MaxAcceleration;
	Move->BrakingDecelerationWalking = T->BrakingDeceleration;
	Move->GroundFriction = T->GroundFriction;
	Move->RotationRate = FRotator(0.f, T->RotationRateYaw, 0.f);
	Move->JumpZVelocity = T->JumpZVelocity;
	Move->AirControl = T->AirControl;
	Move->MaxStepHeight = T->MaxStepHeight;
	Move->SetWalkableFloorAngle(T->WalkableFloorAngle);
	Move->SetCrouchedHalfHeight(T->CrouchedHalfHeight);
	Move->MaxFlySpeed = T->FlySpeed;
	Move->BrakingDecelerationFlying = T->FlySpeed * 2.f;

	CameraBoom->TargetArmLength = T->ArmLength;
	CameraBoom->CameraLagSpeed = T->CameraLagSpeed;
	CameraBoom->ProbeSize = T->ProbeSize;
	CameraBoom->SocketOffset = FVector(0.f, T->ShoulderOffsetY * ShoulderBlend, T->ShoulderOffsetZ);
	CurrentFOV = T->BaseFOV;
	FollowCamera->SetFieldOfView(CurrentFOV);

	Stamina = T->MaxStamina;
}

void AWolfCharacter::OnConstruction(const FTransform& Transform)
{
	Super::OnConstruction(Transform);
	ApplyTuning();
}

void AWolfCharacter::BeginPlay()
{
	Super::BeginPlay();
	ApplyTuning();

	// No BP subclass yet: fall back to the Third Person template mannequin if it is in the project.
	if (!GetMesh()->GetSkeletalMeshAsset())
	{
		if (USkeletalMesh* Quinn = LoadObject<USkeletalMesh>(nullptr, TEXT("/Game/Characters/Mannequins/Meshes/SKM_Quinn_Simple.SKM_Quinn_Simple"), nullptr, LOAD_NoWarn | LOAD_Quiet))
		{
			GetMesh()->SetSkeletalMeshAsset(Quinn);
			if (UClass* Anim = LoadClass<UAnimInstance>(nullptr, TEXT("/Game/Characters/Mannequins/Anims/Unarmed/ABP_Unarmed.ABP_Unarmed_C"), nullptr, LOAD_NoWarn | LOAD_Quiet))
			{
				GetMesh()->SetAnimInstanceClass(Anim);
			}
		}
		else if (UStaticMesh* Cylinder = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cylinder.Cylinder")))
		{
			// No mannequin either (Third Person content pack not added): show a capsule-sized
			// stand-in so the player is visible. The basic shape is 100 cm wide and tall, centred.
			UStaticMeshComponent* Body = NewObject<UStaticMeshComponent>(this, TEXT("PlaceholderBody"));
			Body->SetStaticMesh(Cylinder);
			Body->SetCollisionEnabled(ECollisionEnabled::NoCollision);
			Body->SetupAttachment(GetCapsuleComponent());
			const UCapsuleComponent* Capsule = GetCapsuleComponent();
			Body->SetRelativeScale3D(FVector(Capsule->GetUnscaledCapsuleRadius() * 2.f / 100.f, Capsule->GetUnscaledCapsuleRadius() * 2.f / 100.f, Capsule->GetUnscaledCapsuleHalfHeight() * 2.f / 100.f));
			Body->RegisterComponent();
			UE_LOG(LogWolf, Warning, TEXT("No character mesh found: using a placeholder cylinder. Add the Third Person content pack (docs/setup_checklist.md)."));
		}
	}

	// Preload optional traversal montages so vaulting never hitches.
	GetTuning()->VaultMontage.LoadSynchronous();
	GetTuning()->MantleMontage.LoadSynchronous();

	LastSafeLocation = GetActorLocation();
	if (bSnapToGroundOnBeginPlay && !bSearchingGround)
	{
		const FVector Feet = GetActorLocation() - FVector(0.f, 0.f, GetCapsuleComponent()->GetScaledCapsuleHalfHeight());
		TeleportToLocation(Feet, GetActorRotation().Yaw, true, true);
	}
}

void AWolfCharacter::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);

	if (bVaulting)
	{
		TickVault(DeltaSeconds);
	}
	if (bSearchingGround)
	{
		UpdateGroundSearch();
	}
	UpdateGaitAndSpeed(DeltaSeconds);
	UpdateFlight();
	UpdateCamera(DeltaSeconds);
	UpdateFallGuard(DeltaSeconds);
	UpdateInteractionFocus();
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
void AWolfCharacter::MoveInput(const FVector2D& Axis)
{
	LastMoveMagnitude = FMath::Min(Axis.Size(), 1.f);
	if (!Controller || bVaulting || bSearchingGround || Axis.IsNearlyZero())
	{
		return;
	}
	const FRotator Control = Controller->GetControlRotation();
	const FRotator Basis = bFlyMode ? Control : FRotator(0.f, Control.Yaw, 0.f);
	const FRotationMatrix M(Basis);
	AddMovementInput(M.GetUnitAxis(EAxis::X), Axis.Y);
	AddMovementInput(M.GetUnitAxis(EAxis::Y), Axis.X);
}

void AWolfCharacter::SetSprintHeld(bool bHeld)
{
	bSprintHeld = bHeld;
}

void AWolfCharacter::ToggleCrouch()
{
	if (bFlyMode || bVaulting || bSearchingGround)
	{
		return;
	}
	if (bIsCrouched)
	{
		UnCrouch();
	}
	else if (GetCharacterMovement()->IsMovingOnGround())
	{
		Crouch();
	}
}

void AWolfCharacter::ToggleWalk()
{
	bWalkToggled = !bWalkToggled;
	Toast(this, bWalkToggled ? TEXT("Walk") : TEXT("Jog"));
}

void AWolfCharacter::JumpPressed()
{
	if (bFlyMode)
	{
		bAscendHeld = true;
		return;
	}
	if (bVaulting || bSearchingGround)
	{
		return;
	}
	if (bIsCrouched)
	{
		UnCrouch();
		return;
	}
	if (!TryVault())
	{
		Jump();
	}
}

void AWolfCharacter::JumpReleased()
{
	bAscendHeld = false;
	StopJumping();
}

void AWolfCharacter::SetDescendHeld(bool bHeld)
{
	bDescendHeld = bHeld && bFlyMode;
}

void AWolfCharacter::SwapShoulder()
{
	ShoulderSide = -ShoulderSide;
}

void AWolfCharacter::InteractPressed()
{
	if (AActor* Target = FocusedInteractable.Get())
	{
		IWolfInteractable::Execute_Interact(Target, this);
	}
}

// ---------------------------------------------------------------------------
// Locomotion
// ---------------------------------------------------------------------------
float AWolfCharacter::GetStaminaFraction() const
{
	const UWolfMovementSettings* T = GetTuning();
	return T->bUseStamina && T->MaxStamina > 0.f ? Stamina / T->MaxStamina : 1.f;
}

void AWolfCharacter::UpdateGaitAndSpeed(float DeltaSeconds)
{
	const UWolfMovementSettings* T = GetTuning();
	UCharacterMovementComponent* Move = GetCharacterMovement();

	const bool bMoving = LastMoveMagnitude > 0.1f;
	const bool bCanSprint = !T->bUseStamina || !bStaminaExhausted;
	if (bSprintHeld && bMoving && bCanSprint && !bIsCrouched)
	{
		Gait = EWolfGait::Sprint;
	}
	else if (bWalkToggled || (bMoving && LastMoveMagnitude < T->AnalogWalkThreshold))
	{
		Gait = EWolfGait::Walk;
	}
	else
	{
		Gait = EWolfGait::Jog;
	}

	if (T->bUseStamina)
	{
		const bool bDraining = Gait == EWolfGait::Sprint && Move->IsMovingOnGround() && Move->Velocity.Size2D() > T->JogSpeed;
		Stamina = FMath::Clamp(Stamina + (bDraining ? -T->StaminaDrainPerSecond : T->StaminaRegenPerSecond) * DeltaSeconds, 0.f, T->MaxStamina);
		if (Stamina <= 0.f)
		{
			bStaminaExhausted = true;
		}
		else if (bStaminaExhausted && Stamina > 0.3f * T->MaxStamina)
		{
			bStaminaExhausted = false;
		}
	}

	const float Target = Gait == EWolfGait::Sprint ? T->SprintSpeed : Gait == EWolfGait::Walk ? T->WalkSpeed : T->JogSpeed;
	Move->MaxWalkSpeed = FMath::FInterpTo(Move->MaxWalkSpeed, Target, DeltaSeconds, T->SpeedBlendRate);
	Move->MaxFlySpeed = bSprintHeld ? T->FlySprintSpeed : T->FlySpeed;
}

void AWolfCharacter::UpdateFlight()
{
	if (bFlyMode)
	{
		const float Vertical = (bAscendHeld ? 1.f : 0.f) - (bDescendHeld ? 1.f : 0.f);
		if (Vertical != 0.f)
		{
			AddMovementInput(FVector::UpVector, Vertical);
		}
	}
}

void AWolfCharacter::UpdateCamera(float DeltaSeconds)
{
	const UWolfMovementSettings* T = GetTuning();

	// Shoulder swap: a full side-to-side change takes ShoulderSwapTime, eased.
	const float Step = DeltaSeconds * 2.f / FMath::Max(T->ShoulderSwapTime, 0.01f);
	ShoulderBlend = FMath::Clamp(ShoulderBlend + FMath::Sign(ShoulderSide - ShoulderBlend) * Step, -1.f, 1.f);
	if (FMath::Abs(ShoulderSide - ShoulderBlend) < Step)
	{
		ShoulderBlend = ShoulderSide;
	}
	const float Eased = FMath::InterpEaseInOut(-1.f, 1.f, (ShoulderBlend + 1.f) * 0.5f, 2.f);
	CameraBoom->SocketOffset = FVector(0.f, T->ShoulderOffsetY * Eased, T->ShoulderOffsetZ);

	// Sprint FOV kick only once the character is actually running fast.
	const bool bFast = Gait == EWolfGait::Sprint && GetVelocity().Size2D() > T->JogSpeed * 1.05f;
	CurrentFOV = FMath::FInterpTo(CurrentFOV, T->BaseFOV + (bFast ? T->SprintFOVKick : 0.f), DeltaSeconds, T->FOVBlendRate);
	FollowCamera->SetFieldOfView(CurrentFOV);
}

// ---------------------------------------------------------------------------
// Fly mode, teleport and ground search
// ---------------------------------------------------------------------------
void AWolfCharacter::SetFlyMode(bool bEnable)
{
	bFlyMode = bEnable;
	bAscendHeld = bDescendHeld = false;
	if (bVaulting)
	{
		EndVault();
	}
	bSearchingGround = false;
	UCharacterMovementComponent* Move = GetCharacterMovement();
	if (bEnable)
	{
		UnCrouch();
		SetActorEnableCollision(false);
		Move->SetMovementMode(MOVE_Flying);
		Toast(this, TEXT("Fly mode: Space up, C down, Shift fast. 'walk' to land."));
	}
	else
	{
		// Land on whatever is under us rather than dropping through unloaded tiles.
		const FVector Feet = GetActorLocation() - FVector(0.f, 0.f, GetCapsuleComponent()->GetScaledCapsuleHalfHeight());
		TeleportToLocation(Feet, GetActorRotation().Yaw, true, false);
	}
}

void AWolfCharacter::TeleportToLocation(const FVector& Location, float Yaw, bool bSnapToGround, bool bHasZHint)
{
	if (bVaulting)
	{
		EndVault();
	}
	UCharacterMovementComponent* Move = GetCharacterMovement();
	Move->StopMovementImmediately();

	SetActorLocationAndRotation(Location + FVector(0.f, 0.f, GetCapsuleComponent()->GetScaledCapsuleHalfHeight()), FRotator(0.f, Yaw, 0.f), false, nullptr, ETeleportType::TeleportPhysics);
	if (Controller)
	{
		Controller->SetControlRotation(FRotator(-12.f, Yaw, 0.f));
	}
	if (bFlyMode && !bSnapToGround)
	{
		return;
	}
	if (!bSnapToGround)
	{
		SetActorEnableCollision(true);
		Move->SetMovementMode(MOVE_Walking);
		return;
	}

	bFlyMode = false;
	bSearchingGround = true;
	bSearchHasZHint = bHasZHint;
	SearchLocation = Location;
	SearchStartTime = GetWorld()->GetRealTimeSeconds();
	NextSearchTime = 0.0;
	SearchCandidateTime = -1.0;
	SetActorEnableCollision(false);
	Move->SetMovementMode(MOVE_Flying);
}

void AWolfCharacter::UpdateGroundSearch()
{
	UWorld* World = GetWorld();
	const double Now = World->GetRealTimeSeconds();
	if (Now < NextSearchTime)
	{
		return;
	}
	NextSearchTime = Now + 0.2;

	// Hold position while the tiles under us stream in.
	GetCharacterMovement()->StopMovementImmediately();

	// Walk down through stacked surfaces (tree canopy, roofs, ground) collecting walkable hits.
	FCollisionQueryParams Params(SCENE_QUERY_STAT(WolfGroundSearch), true, this);
	TArray<FVector, TInlineAllocator<8>> Candidates;
	FVector Start = SearchLocation + FVector(0.f, 0.f, 50000.f);
	const FVector End = SearchLocation - FVector(0.f, 0.f, 50000.f);
	for (int32 I = 0; I < 8; ++I)
	{
		FHitResult Hit;
		if (!World->LineTraceSingleByChannel(Hit, Start, End, ECC_Visibility, Params))
		{
			break;
		}
		if (Hit.ImpactNormal.Z > 0.6 && !Cast<APawn>(Hit.GetActor()))
		{
			Candidates.Add(Hit.ImpactPoint);
		}
		Start = Hit.ImpactPoint - FVector(0.f, 0.f, 5.f);
	}

	if (Candidates.Num() > 0)
	{
		FVector Pick = Candidates[0];
		if (bSearchHasZHint)
		{
			for (const FVector& C : Candidates)
			{
				if (FMath::Abs(C.Z - SearchLocation.Z) < FMath::Abs(Pick.Z - SearchLocation.Z))
				{
					Pick = C;
				}
			}
		}
		// Require the same answer twice, 0.6 s apart, so we do not land on a coarse LOD tile.
		if (SearchCandidateTime < 0.0 || FMath::Abs(Pick.Z - SearchCandidate.Z) > 30.0)
		{
			SearchCandidateTime = Now;
			SearchCandidate = Pick;
		}
		else if (Now - SearchCandidateTime >= 0.6)
		{
			FinishGroundSearch(Pick);
			return;
		}
	}

	if (Now - SearchStartTime > GetTuning()->GroundSearchTimeout)
	{
		bSearchingGround = false;
		UE_LOG(LogWolf, Warning, TEXT("No ground under %s after %.0fs; switching to fly mode."), *SearchLocation.ToString(), GetTuning()->GroundSearchTimeout);
		SetFlyMode(true);
		Toast(this, TEXT("Ground has not streamed in yet: flying. Type 'walk' to land."));
	}
}

void AWolfCharacter::FinishGroundSearch(const FVector& GroundPoint)
{
	bSearchingGround = false;
	const FVector Standing = GroundPoint + FVector(0.f, 0.f, GetCapsuleComponent()->GetScaledCapsuleHalfHeight() + 10.f);
	SetActorLocation(Standing, false, nullptr, ETeleportType::TeleportPhysics);
	SetActorEnableCollision(true);
	GetCharacterMovement()->SetMovementMode(MOVE_Walking);
	LastSafeLocation = Standing;
	LastSafeYaw = GetActorRotation().Yaw;
	bHasSafeLocation = true;
	FallStartTime = -1.0;
	UE_LOG(LogWolf, Log, TEXT("Landed at %s after %.1fs"), *Standing.ToString(), GetWorld()->GetRealTimeSeconds() - SearchStartTime);
}

void AWolfCharacter::Landed(const FHitResult& Hit)
{
	Super::Landed(Hit);
	FallStartTime = -1.0;
}

// ---------------------------------------------------------------------------
// Fall-through guard
// ---------------------------------------------------------------------------
void AWolfCharacter::UpdateFallGuard(float DeltaSeconds)
{
	if (!bFallGuardEnabled || bFlyMode || bSearchingGround || bVaulting)
	{
		FallStartTime = -1.0;
		return;
	}
	const UWolfMovementSettings* T = GetTuning();
	const UCharacterMovementComponent* Move = GetCharacterMovement();
	const double Now = GetWorld()->GetTimeSeconds();

	if (Move->IsMovingOnGround())
	{
		FallStartTime = -1.0;
		if (Now >= NextSafeSampleTime && Move->CurrentFloor.IsWalkableFloor() && Move->CurrentFloor.HitResult.GetComponent())
		{
			LastSafeLocation = GetActorLocation();
			LastSafeYaw = GetActorRotation().Yaw;
			bHasSafeLocation = true;
			NextSafeSampleTime = Now + T->SafeSpotInterval;
		}
		return;
	}
	if (!Move->IsFalling())
	{
		return;
	}
	if (FallStartTime < 0.0)
	{
		FallStartTime = Now;
	}
	const double Dropped = LastSafeLocation.Z - GetActorLocation().Z;
	const bool bTooDeep = bHasSafeLocation && Dropped > T->FallGuardDepthM * 100.0;
	const bool bTooLong = Now - FallStartTime > T->FallGuardMaxFallSeconds;
	if (bTooDeep || bTooLong)
	{
		UE_LOG(LogWolf, Warning, TEXT("Fall guard: dropped %.1f m in %.1f s; returning to last safe spot %s"),
			Dropped / 100.0, Now - FallStartTime, *LastSafeLocation.ToString());
		const FVector Feet = LastSafeLocation - FVector(0.f, 0.f, GetCapsuleComponent()->GetScaledCapsuleHalfHeight());
		TeleportToLocation(bHasSafeLocation ? Feet : GetActorLocation(), LastSafeYaw, true, bHasSafeLocation);
		Toast(this, TEXT("Fell through the world: returned to the last safe spot."));
	}
}

// ---------------------------------------------------------------------------
// Interaction focus
// ---------------------------------------------------------------------------
void AWolfCharacter::UpdateInteractionFocus()
{
	UWorld* World = GetWorld();
	const double Now = World->GetTimeSeconds();
	if (Now < NextFocusTime || !IsPlayerControlled())
	{
		return;
	}
	NextFocusTime = Now + 0.15;

	FCollisionObjectQueryParams Objects;
	Objects.AddObjectTypesToQuery(ECC_WorldDynamic);
	Objects.AddObjectTypesToQuery(ECC_WorldStatic);
	FCollisionQueryParams Params(SCENE_QUERY_STAT(WolfInteract), false, this);
	TArray<FOverlapResult> Overlaps;
	World->OverlapMultiByObjectType(Overlaps, GetActorLocation(), FQuat::Identity, Objects, FCollisionShape::MakeSphere(GetTuning()->InteractRadius), Params);

	AActor* Best = nullptr;
	float BestScore = TNumericLimits<float>::Max();
	const FVector Fwd = GetActorForwardVector();
	for (const FOverlapResult& O : Overlaps)
	{
		AActor* A = O.GetActor();
		if (!A || !A->GetClass()->ImplementsInterface(UWolfInteractable::StaticClass()))
		{
			continue;
		}
		const FVector To = A->GetActorLocation() - GetActorLocation();
		// Prefer what is close and in front.
		const float Score = To.Size() * (1.5f - 0.5f * FVector::DotProduct(Fwd, To.GetSafeNormal2D()));
		if (Score < BestScore)
		{
			BestScore = Score;
			Best = A;
		}
	}
	FocusedInteractable = Best;
}

// ---------------------------------------------------------------------------
// Vault / mantle
// ---------------------------------------------------------------------------
bool AWolfCharacter::TryVault()
{
	const UWolfMovementSettings* T = GetTuning();
	UCharacterMovementComponent* Move = GetCharacterMovement();
	if (!T->bEnableVault || !Move->IsMovingOnGround())
	{
		return false;
	}
	UWorld* World = GetWorld();
	const float Radius = GetCapsuleComponent()->GetScaledCapsuleRadius();
	const float Half = GetCapsuleComponent()->GetScaledCapsuleHalfHeight();
	const FVector Loc = GetActorLocation();
	const double Foot = Loc.Z - Half;

	FVector Dir = GetLastMovementInputVector().GetSafeNormal2D();
	if (Dir.IsNearlyZero())
	{
		Dir = GetActorForwardVector().GetSafeNormal2D();
	}
	FCollisionQueryParams Params(SCENE_QUERY_STAT(WolfVault), false, this);
	const FCollisionShape Probe = FCollisionShape::MakeSphere(8.f);

	// 1) A wall just above curb height, ahead of us.
	FHitResult Wall;
	const FVector WallStart(Loc.X, Loc.Y, Foot + T->MinVaultHeight - 10.f);
	if (!World->SweepSingleByChannel(Wall, WallStart, WallStart + Dir * (Radius + T->VaultReach), FQuat::Identity, ECC_Visibility, Probe, Params)
		|| FMath::Abs(Wall.ImpactNormal.Z) > 0.4f)
	{
		return false;
	}
	const FVector In = (-Wall.ImpactNormal).GetSafeNormal2D();
	const FVector WallPoint = Wall.ImpactPoint;

	// 2) Nothing at max height directly over the wall face: the obstacle is low enough.
	FHitResult High;
	const FVector HighStart(Loc.X, Loc.Y, Foot + T->MaxVaultHeight + 15.f);
	const double WallDist = FVector::Dist2D(Loc, WallPoint);
	if (World->SweepSingleByChannel(High, HighStart, HighStart + In * (WallDist + 25.f), FQuat::Identity, ECC_Visibility, Probe, Params))
	{
		return false;
	}

	// 3) The top of the obstacle.
	FHitResult Top;
	const FVector TopXY = WallPoint + In * 12.f;
	if (!World->LineTraceSingleByChannel(Top, FVector(TopXY.X, TopXY.Y, Foot + T->MaxVaultHeight + 15.f), FVector(TopXY.X, TopXY.Y, Foot + T->MinVaultHeight - 20.f), ECC_Visibility, Params))
	{
		return false;
	}
	const double TopZ = Top.ImpactPoint.Z;
	const double Height = TopZ - Foot;
	if (Height < T->MinVaultHeight - 5.f || Height > T->MaxVaultHeight + 5.f)
	{
		return false;
	}

	// 4) Thin enough to vault over, or a ledge to mantle onto?
	double FarEdge = -1.0;
	for (double D = 20.0; D <= T->MaxVaultDepth + 20.0; D += 15.0)
	{
		const FVector P = WallPoint + In * D;
		FHitResult Down;
		const bool bHit = World->LineTraceSingleByChannel(Down, FVector(P.X, P.Y, TopZ + 20.0), FVector(P.X, P.Y, TopZ - 40.0), ECC_Visibility, Params);
		if (!bHit)
		{
			FarEdge = D;
			break;
		}
	}

	const FCollisionShape Body = FCollisionShape::MakeCapsule(Radius - 2.f, Half - 2.f);
	FVector Landing;
	bool bOver = false;
	if (FarEdge > 0.0)
	{
		const FVector L = WallPoint + In * (FarEdge + Radius + 25.0);
		FHitResult Ground;
		const double GroundZ = World->LineTraceSingleByChannel(Ground, FVector(L.X, L.Y, TopZ + 20.0), FVector(L.X, L.Y, Foot - 300.0), ECC_Visibility, Params)
			? Ground.ImpactPoint.Z : Foot;
		Landing = FVector(L.X, L.Y, GroundZ + Half + 2.0);
		bOver = true;
	}
	else
	{
		const FVector L = WallPoint + In * (Radius + 15.0);
		Landing = FVector(L.X, L.Y, TopZ + Half + 2.0);
	}
	if (World->OverlapBlockingTestByChannel(Landing, FQuat::Identity, ECC_Pawn, Body, Params))
	{
		return false;
	}

	// 5) Quadratic path whose midpoint clears the top by 10 cm.
	VaultStart = Loc;
	VaultEnd = Landing;
	const double ClearZ = TopZ + Half + 10.0;
	if (bOver)
	{
		const FVector Mid = WallPoint + In * (FarEdge * 0.5);
		VaultApex = FVector(Mid.X, Mid.Y, (4.0 * ClearZ - VaultStart.Z - VaultEnd.Z) * 0.5);
	}
	else
	{
		VaultApex = FVector(Loc.X, Loc.Y, VaultEnd.Z + 25.0) + In * 10.0;
	}
	VaultDuration = bOver ? T->VaultDuration : T->MantleDuration;
	VaultTime = 0.f;
	bVaulting = true;

	SetActorRotation(FRotator(0.f, In.Rotation().Yaw, 0.f));
	Move->StopMovementImmediately();
	Move->SetMovementMode(MOVE_Custom, WolfCustomMove_Vault);

	if (UAnimMontage* Montage = (bOver ? T->VaultMontage : T->MantleMontage).Get())
	{
		if (UAnimInstance* Anim = GetMesh()->GetAnimInstance())
		{
			Anim->Montage_Play(Montage, Montage->GetPlayLength() / VaultDuration);
		}
	}
	return true;
}

void AWolfCharacter::TickVault(float DeltaSeconds)
{
	VaultTime += DeltaSeconds;
	const float Alpha = FMath::Clamp(VaultTime / FMath::Max(VaultDuration, 0.05f), 0.f, 1.f);
	const float Eased = FMath::SmoothStep(0.f, 1.f, Alpha);
	const FVector Prev = GetActorLocation();
	const FVector Next = Bezier(VaultStart, VaultApex, VaultEnd, Eased);
	SetActorLocation(Next, false, nullptr, ETeleportType::None);
	if (DeltaSeconds > 0.f)
	{
		GetCharacterMovement()->Velocity = (Next - Prev) / DeltaSeconds; // drives locomotion anims
	}
	if (Alpha >= 1.f)
	{
		EndVault();
	}
}

void AWolfCharacter::EndVault()
{
	bVaulting = false;
	UCharacterMovementComponent* Move = GetCharacterMovement();
	const FVector Carry = (VaultEnd - VaultStart).GetSafeNormal2D() * GetTuning()->WalkSpeed;
	Move->SetMovementMode(MOVE_Walking);
	Move->Velocity = Carry;
}
