#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "WolfCharacter.generated.h"

class USpringArmComponent;
class UCameraComponent;
class UWolfMovementSettings;

UENUM(BlueprintType)
enum class EWolfGait : uint8
{
	Walk,
	Jog,
	Sprint,
};

/**
 * The player: GTA-style third-person movement on top of the Game Animation
 * Sample's motion-matching anim blueprint (assign the mesh and AnimClass in
 * BP_WolfCharacter). All tuning comes from UWolfMovementSettings.
 *
 * Input arrives from AWolfPlayerController, which owns the Enhanced Input setup.
 */
UCLASS(Config = Game)
class WOLFPACKCITY_API AWolfCharacter : public ACharacter
{
	GENERATED_BODY()

public:
	AWolfCharacter(const FObjectInitializer& ObjectInitializer);

	virtual void Tick(float DeltaSeconds) override;
	virtual void OnConstruction(const FTransform& Transform) override;

	// --- Input entry points (called by AWolfPlayerController) ---------------------
	void MoveInput(const FVector2D& Axis);
	void SetSprintHeld(bool bHeld);
	void ToggleCrouch();
	void ToggleWalk();
	void JumpPressed();
	void JumpReleased();
	void SetDescendHeld(bool bHeld);
	void SwapShoulder();
	void InteractPressed();

	// --- Modes -------------------------------------------------------------------
	/** Debug flight with no collision ('fly' / 'walk'). */
	UFUNCTION(BlueprintCallable, Category = "Wolf|Character")
	void SetFlyMode(bool bEnable);

	UFUNCTION(BlueprintPure, Category = "Wolf|Character")
	bool IsFlyMode() const { return bFlyMode; }

	/**
	 * Teleport so the character's feet are at Location. With bSnapToGround the character hovers at Location until streamed
	 * ground (Google tiles / landscape) appears under it, then lands; ZHint picks
	 * between stacked surfaces (roofs, trees, ground) when the ground height is known.
	 */
	UFUNCTION(BlueprintCallable, Category = "Wolf|Character")
	void TeleportToLocation(const FVector& Location, float Yaw, bool bSnapToGround, bool bHasZHint);

	UFUNCTION(BlueprintPure, Category = "Wolf|Character")
	bool IsSearchingForGround() const { return bSearchingGround; }

	UFUNCTION(BlueprintCallable, Category = "Wolf|Character")
	void SetFallGuardEnabled(bool bEnable) { bFallGuardEnabled = bEnable; }

	UFUNCTION(BlueprintPure, Category = "Wolf|Character")
	bool IsFallGuardEnabled() const { return bFallGuardEnabled; }

	/** Last place the player stood on walkable ground. */
	UFUNCTION(BlueprintPure, Category = "Wolf|Character")
	FVector GetLastSafeLocation() const { return LastSafeLocation; }

	UFUNCTION(BlueprintPure, Category = "Wolf|Character")
	EWolfGait GetGait() const { return Gait; }

	UFUNCTION(BlueprintPure, Category = "Wolf|Character")
	bool IsVaulting() const { return bVaulting; }

	UFUNCTION(BlueprintPure, Category = "Wolf|Character")
	float GetStaminaFraction() const;

	/** Nearest IWolfInteractable in range, or null. */
	UFUNCTION(BlueprintPure, Category = "Wolf|Character")
	AActor* GetFocusedInteractable() const { return FocusedInteractable.Get(); }

	/** The tuning asset, or the class defaults (the spec values) when none is assigned. */
	const UWolfMovementSettings* GetTuning() const;

	/** Re-apply tuning to the capsule, movement component and camera. */
	UFUNCTION(BlueprintCallable, Category = "Wolf|Character")
	void ApplyTuning();

	USpringArmComponent* GetCameraBoom() const { return CameraBoom; }
	UCameraComponent* GetFollowCamera() const { return FollowCamera; }

	/** Optional tuning asset (DA_WolfMovement). Null = spec defaults. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Wolf|Tuning")
	TObjectPtr<UWolfMovementSettings> MovementSettings;

	/** Snap to streamed ground when the level starts (Google tiles load after BeginPlay). */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Wolf|Safety")
	bool bSnapToGroundOnBeginPlay = true;

protected:
	virtual void BeginPlay() override;
	virtual void Landed(const FHitResult& Hit) override;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Camera")
	TObjectPtr<USpringArmComponent> CameraBoom;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Camera")
	TObjectPtr<UCameraComponent> FollowCamera;

private:
	void UpdateGaitAndSpeed(float DeltaSeconds);
	void UpdateCamera(float DeltaSeconds);
	void UpdateFallGuard(float DeltaSeconds);
	void UpdateInteractionFocus();
	void UpdateFlight();
	void UpdateGroundSearch();
	void FinishGroundSearch(const FVector& GroundPoint);

	bool TryVault();
	void TickVault(float DeltaSeconds);
	void EndVault();

	// Locomotion state
	EWolfGait Gait = EWolfGait::Jog;
	bool bSprintHeld = false;
	bool bWalkToggled = false;
	float LastMoveMagnitude = 0.f;
	float Stamina = 100.f;
	bool bStaminaExhausted = false;

	// Camera state
	float ShoulderSide = 1.f;      // +1 right shoulder, -1 left
	float ShoulderBlend = 1.f;     // current, -1..1
	float CurrentFOV = 90.f;

	// Fly mode
	bool bFlyMode = false;
	float VerticalInput = 0.f;
	bool bAscendHeld = false;
	bool bDescendHeld = false;

	// Vault
	bool bVaulting = false;
	float VaultTime = 0.f;
	float VaultDuration = 0.5f;
	FVector VaultStart = FVector::ZeroVector;
	FVector VaultApex = FVector::ZeroVector;
	FVector VaultEnd = FVector::ZeroVector;

	// Ground search (spawn / teleport while tiles stream)
	bool bSearchingGround = false;
	bool bSearchHasZHint = false;
	FVector SearchLocation = FVector::ZeroVector;
	double SearchStartTime = 0.0;
	double NextSearchTime = 0.0;
	FVector SearchCandidate = FVector::ZeroVector;
	double SearchCandidateTime = -1.0;

	// Fall guard
	bool bFallGuardEnabled = true;
	bool bHasSafeLocation = false;
	FVector LastSafeLocation = FVector::ZeroVector;
	float LastSafeYaw = 0.f;
	double NextSafeSampleTime = 0.0;
	double FallStartTime = -1.0;

	// Interaction
	TWeakObjectPtr<AActor> FocusedInteractable;
	double NextFocusTime = 0.0;
};
