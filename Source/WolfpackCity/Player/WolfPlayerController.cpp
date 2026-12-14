#include "Player/WolfPlayerController.h"
#include "Player/WolfCharacter.h"
#include "Player/WolfMovementSettings.h"
#include "Debug/WolfCheatManager.h"
#include "Environment/WolfEnvironmentSubsystem.h"
#include "UI/WolfHUD.h"
#include "World/WolfGeoLibrary.h"
#include "World/WolfPOISubsystem.h"
#include "Core/WolfProjectSettings.h"
#include "WolfpackCity.h"
#include "EnhancedInputComponent.h"
#include "EnhancedInputSubsystems.h"
#include "InputAction.h"
#include "InputMappingContext.h"
#include "InputModifiers.h"
#include "Camera/PlayerCameraManager.h"
#include "Engine/GameInstance.h"
#include "Engine/LocalPlayer.h"
#include "Engine/World.h"
#include "GameFramework/SpectatorPawn.h"
#include "GameFramework/SpectatorPawnMovement.h"
#include "GameFramework/WorldSettings.h"
#include "Kismet/GameplayStatics.h"
#include "Misc/App.h"

AWolfPlayerController::AWolfPlayerController()
{
	CheatClass = UWolfCheatManager::StaticClass();
}

AWolfCharacter* AWolfPlayerController::GetWolfCharacter() const
{
	if (Mode == EWolfControlMode::Photo)
	{
		return StoredCharacter;
	}
	return Cast<AWolfCharacter>(GetPawn());
}

AWolfHUD* AWolfPlayerController::GetWolfHUD() const
{
	return GetHUD<AWolfHUD>();
}

// ---------------------------------------------------------------------------
// Input construction (spec table in PLAN.md "Player controller spec")
// ---------------------------------------------------------------------------
void AWolfPlayerController::MapKey(UInputAction* Action, const FKey& Key, bool bSwizzleYX, bool bNegate, bool bNegateYOnly, bool bDeadZone)
{
	FEnhancedActionKeyMapping& Mapping = DefaultContext->MapKey(Action, Key);
	if (bDeadZone)
	{
		UInputModifierDeadZone* DZ = NewObject<UInputModifierDeadZone>(this);
		DZ->LowerThreshold = 0.18f;
		DZ->Type = EDeadZoneType::Radial;
		Mapping.Modifiers.Add(DZ);
	}
	if (bSwizzleYX)
	{
		UInputModifierSwizzleAxis* Swizzle = NewObject<UInputModifierSwizzleAxis>(this);
		Swizzle->Order = EInputAxisSwizzle::YXZ;
		Mapping.Modifiers.Add(Swizzle);
	}
	if (bNegate || bNegateYOnly)
	{
		UInputModifierNegate* Negate = NewObject<UInputModifierNegate>(this);
		Negate->bX = !bNegateYOnly;
		Negate->bY = true;
		Negate->bZ = !bNegateYOnly;
		Mapping.Modifiers.Add(Negate);
	}
}

void AWolfPlayerController::BuildDefaultInput()
{
	if (DefaultContext)
	{
		return;
	}
	auto MakeAction = [this](const TCHAR* Name, EInputActionValueType Type)
	{
		UInputAction* A = NewObject<UInputAction>(this, FName(Name));
		A->ValueType = Type;
		return A;
	};
	DefaultContext = NewObject<UInputMappingContext>(this, TEXT("IMC_WolfDefault"));
	MoveAction = MakeAction(TEXT("IA_Move"), EInputActionValueType::Axis2D);
	LookMouseAction = MakeAction(TEXT("IA_LookMouse"), EInputActionValueType::Axis2D);
	LookStickAction = MakeAction(TEXT("IA_LookStick"), EInputActionValueType::Axis2D);
	JumpAction = MakeAction(TEXT("IA_Jump"), EInputActionValueType::Boolean);
	SprintAction = MakeAction(TEXT("IA_Sprint"), EInputActionValueType::Boolean);
	CrouchAction = MakeAction(TEXT("IA_Crouch"), EInputActionValueType::Boolean);
	WalkAction = MakeAction(TEXT("IA_Walk"), EInputActionValueType::Boolean);
	ShoulderAction = MakeAction(TEXT("IA_Shoulder"), EInputActionValueType::Boolean);
	InteractAction = MakeAction(TEXT("IA_Interact"), EInputActionValueType::Boolean);
	MapAction = MakeAction(TEXT("IA_Map"), EInputActionValueType::Boolean);
	PhotoAction = MakeAction(TEXT("IA_Photo"), EInputActionValueType::Boolean);
	ZoomAction = MakeAction(TEXT("IA_MapZoom"), EInputActionValueType::Axis1D);

	// Move: WASD / arrows / left stick. X = right, Y = forward.
	MapKey(MoveAction, EKeys::W, true);
	MapKey(MoveAction, EKeys::S, true, true);
	MapKey(MoveAction, EKeys::A, false, true);
	MapKey(MoveAction, EKeys::D);
	MapKey(MoveAction, EKeys::Up, true);
	MapKey(MoveAction, EKeys::Down, true, true);
	MapKey(MoveAction, EKeys::Left, false, true);
	MapKey(MoveAction, EKeys::Right);
	MapKey(MoveAction, EKeys::Gamepad_Left2D, false, false, false, true);

	// Camera: mouse / right stick.
	MapKey(LookMouseAction, EKeys::Mouse2D);
	MapKey(LookStickAction, EKeys::Gamepad_Right2D, false, false, false, true);

	// Actions.
	MapKey(JumpAction, EKeys::SpaceBar);
	MapKey(JumpAction, EKeys::Gamepad_FaceButton_Bottom);          // A
	MapKey(SprintAction, EKeys::LeftShift);
	MapKey(SprintAction, EKeys::Gamepad_LeftThumbstick);           // L3
	MapKey(SprintAction, EKeys::Gamepad_LeftShoulder);             // LB
	MapKey(CrouchAction, EKeys::C);
	MapKey(CrouchAction, EKeys::Gamepad_FaceButton_Right);         // B
	MapKey(WalkAction, EKeys::LeftAlt);
	MapKey(WalkAction, EKeys::Gamepad_DPad_Down);
	MapKey(ShoulderAction, EKeys::Q);
	MapKey(ShoulderAction, EKeys::Gamepad_RightThumbstick);        // R3
	MapKey(InteractAction, EKeys::E);
	MapKey(InteractAction, EKeys::Gamepad_FaceButton_Left);        // X
	MapKey(MapAction, EKeys::M);
	MapKey(MapAction, EKeys::Gamepad_Special_Left);                // View
	MapKey(PhotoAction, EKeys::P);
	MapKey(PhotoAction, EKeys::Gamepad_DPad_Up);
	MapKey(ZoomAction, EKeys::MouseWheelAxis);
	MapKey(ZoomAction, EKeys::Gamepad_RightTriggerAxis);
	MapKey(ZoomAction, EKeys::Gamepad_LeftTriggerAxis, false, true);
}

void AWolfPlayerController::SetupInputComponent()
{
	Super::SetupInputComponent();
	BuildDefaultInput();

	UEnhancedInputComponent* EIC = Cast<UEnhancedInputComponent>(InputComponent);
	if (!EIC)
	{
		UE_LOG(LogWolf, Error, TEXT("Enhanced Input is not the default input component class; check Config/DefaultInput.ini."));
		return;
	}
	EIC->BindAction(MoveAction, ETriggerEvent::Triggered, this, &AWolfPlayerController::OnMove);
	EIC->BindAction(MoveAction, ETriggerEvent::Completed, this, &AWolfPlayerController::OnMoveStop);
	EIC->BindAction(LookMouseAction, ETriggerEvent::Triggered, this, &AWolfPlayerController::OnLookMouse);
	EIC->BindAction(LookStickAction, ETriggerEvent::Triggered, this, &AWolfPlayerController::OnLookStick);
	EIC->BindAction(JumpAction, ETriggerEvent::Started, this, &AWolfPlayerController::OnJumpStart);
	EIC->BindAction(JumpAction, ETriggerEvent::Completed, this, &AWolfPlayerController::OnJumpEnd);
	EIC->BindAction(SprintAction, ETriggerEvent::Started, this, &AWolfPlayerController::OnSprintStart);
	EIC->BindAction(SprintAction, ETriggerEvent::Completed, this, &AWolfPlayerController::OnSprintEnd);
	EIC->BindAction(CrouchAction, ETriggerEvent::Started, this, &AWolfPlayerController::OnCrouchStart);
	EIC->BindAction(CrouchAction, ETriggerEvent::Completed, this, &AWolfPlayerController::OnCrouchEnd);
	EIC->BindAction(WalkAction, ETriggerEvent::Started, this, &AWolfPlayerController::OnWalkToggle);
	EIC->BindAction(ShoulderAction, ETriggerEvent::Started, this, &AWolfPlayerController::OnShoulder);
	EIC->BindAction(InteractAction, ETriggerEvent::Started, this, &AWolfPlayerController::OnInteract);
	EIC->BindAction(MapAction, ETriggerEvent::Started, this, &AWolfPlayerController::OnMap);
	EIC->BindAction(PhotoAction, ETriggerEvent::Started, this, &AWolfPlayerController::OnPhoto);
	EIC->BindAction(ZoomAction, ETriggerEvent::Triggered, this, &AWolfPlayerController::OnZoom);
}

void AWolfPlayerController::BeginPlay()
{
	Super::BeginPlay();
	BuildDefaultInput();
	if (IsLocalController())
	{
		if (UEnhancedInputLocalPlayerSubsystem* Sub = ULocalPlayer::GetSubsystem<UEnhancedInputLocalPlayerSubsystem>(GetLocalPlayer()))
		{
			Sub->AddMappingContext(DefaultContext, 0);
		}
		SetInputMode(FInputModeGameOnly());
		bShowMouseCursor = false;
	}
	if (PlayerCameraManager)
	{
		const UWolfMovementSettings* T = GetDefault<UWolfMovementSettings>();
		if (const AWolfCharacter* C = GetWolfCharacter())
		{
			T = C->GetTuning();
		}
		PlayerCameraManager->ViewPitchMin = T->MinPitch;
		PlayerCameraManager->ViewPitchMax = T->MaxPitch;
	}
}

void AWolfPlayerController::OnPossess(APawn* InPawn)
{
	Super::OnPossess(InPawn);
	if (const AWolfCharacter* C = Cast<AWolfCharacter>(InPawn))
	{
		if (PlayerCameraManager)
		{
			PlayerCameraManager->ViewPitchMin = C->GetTuning()->MinPitch;
			PlayerCameraManager->ViewPitchMax = C->GetTuning()->MaxPitch;
		}
	}
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------
void AWolfPlayerController::OnMove(const FInputActionValue& Value)
{
	const FVector2D Axis = Value.Get<FVector2D>();
	switch (Mode)
	{
	case EWolfControlMode::Play:
		if (AWolfCharacter* C = GetWolfCharacter())
		{
			C->MoveInput(Axis);
		}
		break;
	case EWolfControlMode::Map:
		MapNavInput = Axis;
		break;
	case EWolfControlMode::Photo:
		if (APawn* P = GetPawn())
		{
			const FRotationMatrix M(GetControlRotation());
			P->AddMovementInput(M.GetUnitAxis(EAxis::X), Axis.Y);
			P->AddMovementInput(M.GetUnitAxis(EAxis::Y), Axis.X);
		}
		break;
	}
}

void AWolfPlayerController::OnMoveStop(const FInputActionValue& Value)
{
	MapNavInput = FVector2D::ZeroVector;
	NextMapNavTime = 0.0;
	if (AWolfCharacter* C = GetWolfCharacter())
	{
		C->MoveInput(FVector2D::ZeroVector);
	}
}

void AWolfPlayerController::ApplyLook(const FVector2D& DegreesYawPitch)
{
	if (Mode == EWolfControlMode::Map)
	{
		return;
	}
	const AWolfCharacter* C = GetWolfCharacter();
	const bool bInvert = C ? C->GetTuning()->bInvertY : false;
	AddYawInput(DegreesYawPitch.X);
	AddPitchInput(bInvert ? -DegreesYawPitch.Y : DegreesYawPitch.Y);
}

void AWolfPlayerController::OnLookMouse(const FInputActionValue& Value)
{
	const AWolfCharacter* C = GetWolfCharacter();
	const float Sens = (C ? C->GetTuning()->MouseSensitivity : 0.15f) * LookSensitivityScale;
	ApplyLook(Value.Get<FVector2D>() * Sens);
}

void AWolfPlayerController::OnLookStick(const FInputActionValue& Value)
{
	const AWolfCharacter* C = GetWolfCharacter();
	const FVector2D Rate = (C ? C->GetTuning()->GamepadLookRate : FVector2D(170.f, 120.f)) * LookSensitivityScale;
	// Real delta so photo mode (time dilation) still turns at full speed.
	const float Dt = FMath::Min(FApp::GetDeltaTime(), 0.1);
	const FVector2D V = Value.Get<FVector2D>();
	ApplyLook(FVector2D(V.X * Rate.X, V.Y * Rate.Y) * Dt);
}

void AWolfPlayerController::OnJumpStart()
{
	switch (Mode)
	{
	case EWolfControlMode::Play:
		if (AWolfCharacter* C = GetWolfCharacter()) { C->JumpPressed(); }
		break;
	case EWolfControlMode::Map:
		if (AWolfHUD* HUD = GetWolfHUD())
		{
			FWolfPOI POI;
			if (HUD->GetSelectedPOI(POI)) { TravelToPOI(POI); }
		}
		break;
	case EWolfControlMode::Photo:
		bPhotoAscend = true;
		break;
	}
}

void AWolfPlayerController::OnJumpEnd()
{
	bPhotoAscend = false;
	if (AWolfCharacter* C = GetWolfCharacter()) { C->JumpReleased(); }
}

void AWolfPlayerController::OnSprintStart()
{
	bPhotoFast = true;
	if (AWolfCharacter* C = GetWolfCharacter()) { C->SetSprintHeld(true); }
}

void AWolfPlayerController::OnSprintEnd()
{
	bPhotoFast = false;
	if (AWolfCharacter* C = GetWolfCharacter()) { C->SetSprintHeld(false); }
}

void AWolfPlayerController::OnCrouchStart()
{
	switch (Mode)
	{
	case EWolfControlMode::Play:
		if (AWolfCharacter* C = GetWolfCharacter())
		{
			C->ToggleCrouch();
			C->SetDescendHeld(true);
		}
		break;
	case EWolfControlMode::Map:
		SetMapOpen(false); // B = back
		break;
	case EWolfControlMode::Photo:
		bPhotoDescend = true;
		break;
	}
}

void AWolfPlayerController::OnCrouchEnd()
{
	bPhotoDescend = false;
	if (AWolfCharacter* C = GetWolfCharacter()) { C->SetDescendHeld(false); }
}

void AWolfPlayerController::OnWalkToggle()
{
	if (Mode == EWolfControlMode::Play)
	{
		if (AWolfCharacter* C = GetWolfCharacter()) { C->ToggleWalk(); }
	}
}

void AWolfPlayerController::OnShoulder()
{
	if (Mode == EWolfControlMode::Play)
	{
		if (AWolfCharacter* C = GetWolfCharacter()) { C->SwapShoulder(); }
	}
	else if (Mode == EWolfControlMode::Photo)
	{
		if (UWolfEnvironmentSubsystem* Env = GetWorld()->GetSubsystem<UWolfEnvironmentSubsystem>())
		{
			const EWolfWeather Next = static_cast<EWolfWeather>((static_cast<uint8>(Env->GetWeather()) + 1) % static_cast<uint8>(EWolfWeather::Count));
			Env->SetWeather(Next, 0.f);
			if (AWolfHUD* HUD = GetWolfHUD()) { HUD->ShowMessage(FString::Printf(TEXT("Weather: %s"), *UWolfEnvironmentSubsystem::WeatherToString(Next))); }
		}
	}
}

void AWolfPlayerController::OnInteract()
{
	switch (Mode)
	{
	case EWolfControlMode::Play:
		if (AWolfHUD* HUD = GetWolfHUD(); HUD && HUD->IsPlaqueVisible())
		{
			HUD->HidePlaque();
		}
		else if (AWolfCharacter* C = GetWolfCharacter())
		{
			C->InteractPressed();
		}
		break;
	case EWolfControlMode::Map:
		OnJumpStart();
		break;
	case EWolfControlMode::Photo:
		if (UWolfEnvironmentSubsystem* Env = GetWorld()->GetSubsystem<UWolfEnvironmentSubsystem>())
		{
			Env->SetTimeOfDay(FMath::Fmod(Env->GetTimeOfDay() + 1.f, 24.f));
			if (AWolfHUD* HUD = GetWolfHUD()) { HUD->ShowMessage(FString::Printf(TEXT("Time: %s"), *Env->GetClockString())); }
		}
		break;
	}
}

void AWolfPlayerController::OnMap()
{
	if (Mode == EWolfControlMode::Photo)
	{
		if (AWolfHUD* HUD = GetWolfHUD()) { HUD->SetHUDHidden(!HUD->IsHUDHidden()); }
		return;
	}
	SetMapOpen(Mode != EWolfControlMode::Map);
}

void AWolfPlayerController::OnPhoto()
{
	SetPhotoMode(Mode != EWolfControlMode::Photo);
}

void AWolfPlayerController::OnZoom(const FInputActionValue& Value)
{
	if (AWolfHUD* HUD = GetWolfHUD())
	{
		HUD->ZoomMap(Value.Get<float>());
	}
}

void AWolfPlayerController::PlayerTick(float DeltaTime)
{
	Super::PlayerTick(DeltaTime);

	if (Mode == EWolfControlMode::Map && FMath::Abs(MapNavInput.Y) > 0.5f)
	{
		const double Now = FPlatformTime::Seconds();
		if (Now >= NextMapNavTime)
		{
			const bool bFirst = NextMapNavTime == 0.0;
			NextMapNavTime = Now + (bFirst ? 0.35 : 0.12);
			if (AWolfHUD* HUD = GetWolfHUD())
			{
				HUD->MoveMapSelection(MapNavInput.Y > 0.f ? -1 : 1);
			}
		}
	}

	if (Mode == EWolfControlMode::Photo)
	{
		if (APawn* P = GetPawn())
		{
			const float Vertical = (bPhotoAscend ? 1.f : 0.f) - (bPhotoDescend ? 1.f : 0.f);
			if (Vertical != 0.f)
			{
				P->AddMovementInput(FVector::UpVector, Vertical);
			}
			if (USpectatorPawnMovement* Move = P->FindComponentByClass<USpectatorPawnMovement>())
			{
				Move->MaxSpeed = bPhotoFast ? 4000.f : 800.f;
			}
		}
	}
}

// ---------------------------------------------------------------------------
// Map and photo mode
// ---------------------------------------------------------------------------
void AWolfPlayerController::SetMapOpen(bool bOpen)
{
	if (Mode == EWolfControlMode::Photo)
	{
		return;
	}
	Mode = bOpen ? EWolfControlMode::Map : EWolfControlMode::Play;
	MapNavInput = FVector2D::ZeroVector;
	if (AWolfCharacter* C = GetWolfCharacter())
	{
		C->MoveInput(FVector2D::ZeroVector);
	}
	if (AWolfHUD* HUD = GetWolfHUD())
	{
		HUD->SetMapOpen(bOpen);
	}
}

void AWolfPlayerController::SetPhotoMode(bool bEnable)
{
	if (bEnable == (Mode == EWolfControlMode::Photo))
	{
		return;
	}
	UWorld* World = GetWorld();
	if (bEnable)
	{
		SetMapOpen(false);
		StoredCharacter = Cast<AWolfCharacter>(GetPawn());
		if (!StoredCharacter)
		{
			return;
		}
		StoredControlRotation = GetControlRotation();
		FVector CamLoc;
		FRotator CamRot;
		GetPlayerViewPoint(CamLoc, CamRot);
		FActorSpawnParameters Params;
		Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
		ASpectatorPawn* Spectator = World->SpawnActor<ASpectatorPawn>(ASpectatorPawn::StaticClass(), CamLoc, CamRot, Params);
		if (!Spectator)
		{
			return;
		}
		// Our Enhanced Input bindings drive it; skip DefaultPawn's legacy WASD bindings.
		Spectator->bAddDefaultMovementBindings = false;
		PhotoPawn = Spectator;
		Mode = EWolfControlMode::Photo;
		Possess(PhotoPawn);
		SetControlRotation(CamRot);
		// Freeze the world; the spectator movement ignores time dilation.
		UGameplayStatics::SetGlobalTimeDilation(this, World->GetWorldSettings()->MinGlobalTimeDilation);
		if (AWolfHUD* HUD = GetWolfHUD()) { HUD->SetPhotoMode(true); }
	}
	else
	{
		UGameplayStatics::SetGlobalTimeDilation(this, 1.f);
		Mode = EWolfControlMode::Play;
		if (StoredCharacter)
		{
			Possess(StoredCharacter);
			SetControlRotation(StoredControlRotation);
		}
		if (PhotoPawn)
		{
			PhotoPawn->Destroy();
			PhotoPawn = nullptr;
		}
		StoredCharacter = nullptr;
		bPhotoAscend = bPhotoDescend = bPhotoFast = false;
		if (AWolfHUD* HUD = GetWolfHUD()) { HUD->SetPhotoMode(false); }
	}
}

bool AWolfPlayerController::TravelToPOI(const FWolfPOI& POI)
{
	AWolfCharacter* C = GetWolfCharacter();
	const UWolfPOISubsystem* POIs = GetGameInstance()->GetSubsystem<UWolfPOISubsystem>();
	if (!C || !POIs)
	{
		return false;
	}
	SetPhotoMode(false);
	SetMapOpen(false);
	bool bHasElevation = false;
	const FVector Loc = POIs->GetSpawnLocation(POI, bHasElevation);
	C->SetFlyMode(false);
	C->TeleportToLocation(Loc, POIs->GetSpawnYaw(POI), true, bHasElevation);
	if (AWolfHUD* HUD = GetWolfHUD())
	{
		HUD->ShowMessage(FString::Printf(TEXT("Travelling to %s"), *POI.Data.DisplayName));
	}
	UE_LOG(LogWolf, Display, TEXT("tp %s -> %s (%s)"), *POI.Id.ToString(), *Loc.ToString(), bHasElevation ? TEXT("known ground") : TEXT("snap to ground"));
	return true;
}

FString AWolfPlayerController::TeleportCommand(const TArray<FString>& Args)
{
	const UWolfPOISubsystem* POIs = GetGameInstance()->GetSubsystem<UWolfPOISubsystem>();
	AWolfCharacter* C = GetWolfCharacter();
	if (!POIs || !C)
	{
		return TEXT("tp: no player character");
	}
	if (Args.Num() == 0)
	{
		FString List;
		for (const FWolfPOI& P : POIs->GetPOIs())
		{
			List += P.Id.ToString() + TEXT(" ");
		}
		return FString::Printf(TEXT("usage: tp <poi> | tp <lat> <lon> | tp home. POIs: %s"), *List);
	}
	// tp <lat> <lon>
	if (Args.Num() >= 2 && Args[0].IsNumeric() && Args[1].IsNumeric())
	{
		const double Lat = FCString::Atod(*Args[0]);
		const double Lon = FCString::Atod(*Args[1]);
		const FVector Loc = UWolfGeoLibrary::GeodeticToUnreal(Lat, Lon, UWolfGeoLibrary::GetOrigin().Height);
		SetPhotoMode(false);
		C->SetFlyMode(false);
		C->TeleportToLocation(Loc, C->GetActorRotation().Yaw, true, false);
		return FString::Printf(TEXT("tp %s"), *UWolfGeoLibrary::FormatLatLon(Lat, Lon));
	}
	FString Query = FString::Join(Args, TEXT(" "));
	if (Query.Equals(TEXT("home"), ESearchCase::IgnoreCase))
	{
		Query = GetDefault<UWolfProjectSettings>()->DefaultSpawnPOI;
	}
	FWolfPOI POI;
	if (!POIs->FindPOI(Query, POI))
	{
		return FString::Printf(TEXT("tp: no POI matches '%s' (type 'pois' for the list)"), *Query);
	}
	TravelToPOI(POI);
	return FString::Printf(TEXT("tp %s (%s)%s"), *POI.Data.DisplayName, *POI.Id.ToString(),
		POI.Data.Source == TEXT("fallback") ? TEXT(" [estimated position: run the data pipeline]") : TEXT(""));
}
