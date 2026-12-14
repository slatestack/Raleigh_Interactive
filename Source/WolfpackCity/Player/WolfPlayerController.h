#pragma once

#include "CoreMinimal.h"
#include "GameFramework/PlayerController.h"
#include "InputActionValue.h"
#include "World/WolfPOITypes.h"
#include "WolfPlayerController.generated.h"

class UInputAction;
class UInputMappingContext;
class AWolfCharacter;
class AWolfHUD;

UENUM(BlueprintType)
enum class EWolfControlMode : uint8
{
	Play,
	Map,
	Photo,
};

/**
 * Owns all player input. Bindings are built in C++ from the Player controller
 * spec table (keyboard/mouse + gamepad), so no input .uasset files are needed,
 * and routed to the character, the full-screen map, or the photo-mode camera.
 */
UCLASS()
class WOLFPACKCITY_API AWolfPlayerController : public APlayerController
{
	GENERATED_BODY()

public:
	AWolfPlayerController();

	virtual void PlayerTick(float DeltaTime) override;

	UFUNCTION(BlueprintPure, Category = "Wolf|Input")
	EWolfControlMode GetControlMode() const { return Mode; }

	UFUNCTION(BlueprintCallable, Category = "Wolf|Map")
	void SetMapOpen(bool bOpen);

	UFUNCTION(BlueprintCallable, Category = "Wolf|Photo")
	void SetPhotoMode(bool bEnable);

	/** Teleport the player to a POI (fast travel / 'tp'). */
	UFUNCTION(BlueprintCallable, Category = "Wolf|POI")
	bool TravelToPOI(const FWolfPOI& POI);

	/** 'tp' argument parsing: POI id/alias/name, "lat lon", or "home". Returns a message for the console. */
	FString TeleportCommand(const TArray<FString>& Args);

	AWolfCharacter* GetWolfCharacter() const;
	AWolfHUD* GetWolfHUD() const;

	/** Mouse/gamepad look multipliers, from the character tuning asset. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Wolf|Input")
	float LookSensitivityScale = 1.f;

protected:
	virtual void BeginPlay() override;
	virtual void SetupInputComponent() override;
	virtual void OnPossess(APawn* InPawn) override;

private:
	void BuildDefaultInput();
	void MapKey(UInputAction* Action, const FKey& Key, bool bSwizzleYX = false, bool bNegate = false, bool bNegateYOnly = false, bool bDeadZone = false);

	// Handlers
	void OnMove(const FInputActionValue& Value);
	void OnMoveStop(const FInputActionValue& Value);
	void OnLookMouse(const FInputActionValue& Value);
	void OnLookStick(const FInputActionValue& Value);
	void OnJumpStart();
	void OnJumpEnd();
	void OnSprintStart();
	void OnSprintEnd();
	void OnCrouchStart();
	void OnCrouchEnd();
	void OnWalkToggle();
	void OnShoulder();
	void OnInteract();
	void OnMap();
	void OnPhoto();
	void OnZoom(const FInputActionValue& Value);

	void ApplyLook(const FVector2D& DegreesYawPitch);

	EWolfControlMode Mode = EWolfControlMode::Play;

	UPROPERTY(Transient) TObjectPtr<UInputMappingContext> DefaultContext;
	UPROPERTY(Transient) TObjectPtr<UInputAction> MoveAction;
	UPROPERTY(Transient) TObjectPtr<UInputAction> LookMouseAction;
	UPROPERTY(Transient) TObjectPtr<UInputAction> LookStickAction;
	UPROPERTY(Transient) TObjectPtr<UInputAction> JumpAction;
	UPROPERTY(Transient) TObjectPtr<UInputAction> SprintAction;
	UPROPERTY(Transient) TObjectPtr<UInputAction> CrouchAction;
	UPROPERTY(Transient) TObjectPtr<UInputAction> WalkAction;
	UPROPERTY(Transient) TObjectPtr<UInputAction> ShoulderAction;
	UPROPERTY(Transient) TObjectPtr<UInputAction> InteractAction;
	UPROPERTY(Transient) TObjectPtr<UInputAction> MapAction;
	UPROPERTY(Transient) TObjectPtr<UInputAction> PhotoAction;
	UPROPERTY(Transient) TObjectPtr<UInputAction> ZoomAction;

	// Map list navigation (stick/keys repeat while held)
	FVector2D MapNavInput = FVector2D::ZeroVector;
	double NextMapNavTime = 0.0;

	// Photo mode
	UPROPERTY(Transient) TObjectPtr<APawn> PhotoPawn;
	UPROPERTY(Transient) TObjectPtr<AWolfCharacter> StoredCharacter;
	FRotator StoredControlRotation = FRotator::ZeroRotator;
	bool bPhotoAscend = false;
	bool bPhotoDescend = false;
	bool bPhotoFast = false;
};
