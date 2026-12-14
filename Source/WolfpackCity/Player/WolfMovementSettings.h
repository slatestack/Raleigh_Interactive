#pragma once

#include "CoreMinimal.h"
#include "Engine/DataAsset.h"
#include "WolfMovementSettings.generated.h"

class UAnimMontage;

/**
 * Every AWolfCharacter tuning value from the Player controller spec (PLAN.md).
 * Create a DA_WolfMovement asset from this class to tune in the editor; the C++
 * defaults below are the spec values and are used when no asset is assigned.
 */
UCLASS(BlueprintType)
class WOLFPACKCITY_API UWolfMovementSettings : public UPrimaryDataAsset
{
	GENERATED_BODY()

public:
	// --- Locomotion (cm/s) ---------------------------------------------------
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Locomotion") float WalkSpeed = 160.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Locomotion") float JogSpeed = 350.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Locomotion") float SprintSpeed = 650.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Locomotion") float CrouchSpeed = 120.f;
	/** Analog stick deflection below which the character walks instead of jogging. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Locomotion", meta = (ClampMin = "0", ClampMax = "1")) float AnalogWalkThreshold = 0.5f;
	/** How quickly MaxWalkSpeed blends between walk/jog/sprint (1/s). Gives weight to speed changes. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Locomotion") float SpeedBlendRate = 5.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Locomotion") float MaxAcceleration = 1500.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Locomotion") float BrakingDeceleration = 1300.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Locomotion") float GroundFriction = 6.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Locomotion") float RotationRateYaw = 540.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Locomotion") float JumpZVelocity = 460.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Locomotion") float AirControl = 0.3f;

	// --- Stamina (optional) --------------------------------------------------
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Stamina") bool bUseStamina = false;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Stamina", meta = (EditCondition = "bUseStamina")) float MaxStamina = 100.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Stamina", meta = (EditCondition = "bUseStamina")) float StaminaDrainPerSecond = 12.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Stamina", meta = (EditCondition = "bUseStamina")) float StaminaRegenPerSecond = 18.f;

	// --- Capsule and ground rules -------------------------------------------
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Capsule") float CapsuleRadius = 34.f;
	/** Half of the 180 cm capsule height. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Capsule") float CapsuleHalfHeight = 90.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Capsule") float CrouchedHalfHeight = 60.f;
	/** Curbs. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Capsule") float MaxStepHeight = 45.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Capsule") float WalkableFloorAngle = 46.f;

	// --- Vault / mantle -------------------------------------------------------
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Vault") bool bEnableVault = true;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Vault") float MinVaultHeight = 50.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Vault") float MaxVaultHeight = 120.f;
	/** How far ahead of the capsule to look for an obstacle. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Vault") float VaultReach = 90.f;
	/** Obstacles thinner than this are vaulted over; thicker ones are mantled onto. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Vault") float MaxVaultDepth = 110.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Vault") float VaultDuration = 0.5f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Vault") float MantleDuration = 0.55f;
	/** Optional montages (the Game Animation Sample has traversal montages). */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Vault") TSoftObjectPtr<UAnimMontage> VaultMontage;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Vault") TSoftObjectPtr<UAnimMontage> MantleMontage;

	// --- Camera ---------------------------------------------------------------
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Camera") float ArmLength = 320.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Camera") float CameraLagSpeed = 10.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Camera") float ShoulderOffsetY = 45.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Camera") float ShoulderOffsetZ = 55.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Camera") float ShoulderSwapTime = 0.25f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Camera") float BaseFOV = 90.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Camera") float SprintFOVKick = 8.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Camera") float FOVBlendRate = 6.f;
	/** Collision probe radius: keeps the camera out of walls. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Camera") float ProbeSize = 14.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Camera") float MinPitch = -75.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Camera") float MaxPitch = 60.f;
	/** Degrees per mouse count. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Camera") float MouseSensitivity = 0.15f;
	/** Degrees per second at full right-stick deflection. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Camera") FVector2D GamepadLookRate = FVector2D(170.f, 120.f);
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Camera") bool bInvertY = false;

	// --- Safety ---------------------------------------------------------------
	/** Teleport back to the last safe spot after dropping this far below it (m). */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Safety") float FallGuardDepthM = 40.f;
	/** ...or after falling for this long (s). */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Safety") float FallGuardMaxFallSeconds = 8.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Safety") float SafeSpotInterval = 0.25f;
	/** Wait this long for streamed ground under a spawn/teleport before giving up and flying. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Safety") float GroundSearchTimeout = 20.f;

	// --- Debug flight -----------------------------------------------------------
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Fly") float FlySpeed = 2500.f;
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Fly") float FlySprintSpeed = 9000.f;

	// --- Interaction ------------------------------------------------------------
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Interaction") float InteractRadius = 300.f;
};
