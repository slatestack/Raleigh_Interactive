#include "Environment/WolfEnvironmentSubsystem.h"
#include "Environment/WolfSolar.h"
#include "Core/WolfProjectSettings.h"
#include "World/WolfGeoLibrary.h"
#include "World/WolfPOISubsystem.h"
#include "WolfpackCity.h"
#include "Camera/PlayerCameraManager.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Components/LightComponent.h"
#include "Components/SkyLightComponent.h"
#include "Engine/DirectionalLight.h"
#include "Engine/ExponentialHeightFog.h"
#include "Engine/GameInstance.h"
#include "Engine/SkyLight.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialParameterCollection.h"
#include "Materials/MaterialParameterCollectionInstance.h"
#include "NiagaraComponent.h"
#include "NiagaraFunctionLibrary.h"
#include "NiagaraSystem.h"
#include "Sound/SoundBase.h"
#include "UObject/UnrealType.h"

namespace
{
	bool SetNumber(UObject* Obj, FName Name, double Value)
	{
		FProperty* P = Obj->GetClass()->FindPropertyByName(Name);
		if (FDoubleProperty* D = CastField<FDoubleProperty>(P)) { D->SetPropertyValue_InContainer(Obj, Value); return true; }
		if (FFloatProperty* F = CastField<FFloatProperty>(P)) { F->SetPropertyValue_InContainer(Obj, static_cast<float>(Value)); return true; }
		if (FIntProperty* I = CastField<FIntProperty>(P)) { I->SetPropertyValue_InContainer(Obj, FMath::RoundToInt(Value)); return true; }
		return false;
	}

	bool SetBool(UObject* Obj, FName Name, bool bValue)
	{
		if (FBoolProperty* B = CastField<FBoolProperty>(Obj->GetClass()->FindPropertyByName(Name)))
		{
			B->SetPropertyValue_InContainer(Obj, bValue);
			return true;
		}
		return false;
	}
}

// ---------------------------------------------------------------------------
// Weather presets
// ---------------------------------------------------------------------------
FWolfWeatherState FWolfWeatherState::Lerp(const FWolfWeatherState& A, const FWolfWeatherState& B, float T)
{
	FWolfWeatherState R;
	R.FogDensity = FMath::Lerp(A.FogDensity, B.FogDensity, T);
	R.CloudCoverage = FMath::Lerp(A.CloudCoverage, B.CloudCoverage, T);
	R.Wetness = FMath::Lerp(A.Wetness, B.Wetness, T);
	R.RainIntensity = FMath::Lerp(A.RainIntensity, B.RainIntensity, T);
	R.SunScale = FMath::Lerp(A.SunScale, B.SunScale, T);
	R.SkyScale = FMath::Lerp(A.SkyScale, B.SkyScale, T);
	return R;
}

FWolfWeatherState FWolfWeatherState::Preset(EWolfWeather W)
{
	FWolfWeatherState S;
	switch (W)
	{
	case EWolfWeather::Overcast:
		S.FogDensity = 0.012f; S.CloudCoverage = 0.85f; S.Wetness = 0.f; S.RainIntensity = 0.f; S.SunScale = 0.35f; S.SkyScale = 0.8f;
		break;
	case EWolfWeather::Rain:
		S.FogDensity = 0.025f; S.CloudCoverage = 1.f; S.Wetness = 1.f; S.RainIntensity = 1.f; S.SunScale = 0.2f; S.SkyScale = 0.6f;
		break;
	case EWolfWeather::Fog:
		S.FogDensity = 0.12f; S.CloudCoverage = 0.7f; S.Wetness = 0.25f; S.RainIntensity = 0.f; S.SunScale = 0.3f; S.SkyScale = 0.7f;
		break;
	default:
		break; // Clear: struct defaults
	}
	return S;
}

FString UWolfEnvironmentSubsystem::WeatherToString(EWolfWeather W)
{
	switch (W)
	{
	case EWolfWeather::Overcast: return TEXT("overcast");
	case EWolfWeather::Rain: return TEXT("rain");
	case EWolfWeather::Fog: return TEXT("fog");
	default: return TEXT("clear");
	}
}

bool UWolfEnvironmentSubsystem::WeatherFromString(const FString& S, EWolfWeather& Out)
{
	for (uint8 I = 0; I < static_cast<uint8>(EWolfWeather::Count); ++I)
	{
		if (WeatherToString(static_cast<EWolfWeather>(I)).Equals(S, ESearchCase::IgnoreCase))
		{
			Out = static_cast<EWolfWeather>(I);
			return true;
		}
	}
	return false;
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------
bool UWolfEnvironmentSubsystem::ShouldCreateSubsystem(UObject* Outer) const
{
	const UWorld* World = Cast<UWorld>(Outer);
	return World && (World->WorldType == EWorldType::Game || World->WorldType == EWorldType::PIE);
}

TStatId UWolfEnvironmentSubsystem::GetStatId() const
{
	RETURN_QUICK_DECLARE_CYCLE_STAT(UWolfEnvironmentSubsystem, STATGROUP_Tickables);
}

void UWolfEnvironmentSubsystem::OnWorldBeginPlay(UWorld& InWorld)
{
	Super::OnWorldBeginPlay(InWorld);
	const UWolfProjectSettings* Settings = GetDefault<UWolfProjectSettings>();
	TimeScale = Settings->DefaultTimeScale;

	// Today's date in Raleigh; the clock starts at the configured hour (or now).
	const FDateTime Utc = FDateTime::UtcNow();
	FDateTime Local = Utc + FTimespan::FromHours(-5.0);
	if (WolfSolar::IsUSEasternDST(Local.GetYear(), Local.GetMonth(), Local.GetDay(), Local.GetHour()))
	{
		Local += FTimespan::FromHours(1.0);
	}
	Year = Local.GetYear();
	Month = Local.GetMonth();
	Day = Local.GetDay();
	TimeOfDay = Settings->StartTimeOfDay >= 0.f ? Settings->StartTimeOfDay : Local.GetHour() + Local.GetMinute() / 60.f;

	WeatherMPC = Cast<UMaterialParameterCollection>(Settings->WeatherParameterCollection.TryLoad());
	Current = FromState = ToState = FWolfWeatherState::Preset(Weather);

	DiscoverActors();
	ApplySun();
	ApplyWeather(Current);
}

void UWolfEnvironmentSubsystem::DiscoverActors()
{
	UWorld* World = GetWorld();
	CesiumSunSky.Reset();
	SunLight.Reset();
	SkyLight.Reset();
	Fog.Reset();
	NightLights.Reset();

	for (TActorIterator<AActor> It(World); It; ++It)
	{
		AActor* A = *It;
		if (!CesiumSunSky.IsValid() && A->GetClass()->GetName().Contains(TEXT("CesiumSunSky")))
		{
			CesiumSunSky = A;
			SunLight = A->FindComponentByClass<UDirectionalLightComponent>();
			SkyLight = A->FindComponentByClass<USkyLightComponent>();
		}
		if (A->ActorHasTag(TEXT("WolfNightLight")))
		{
			TArray<ULightComponent*> Lights;
			A->GetComponents(Lights);
			for (ULightComponent* L : Lights)
			{
				NightLights.Add(L);
			}
		}
	}
	if (!SunLight.IsValid())
	{
		for (TActorIterator<ADirectionalLight> It(World); It; ++It)
		{
			SunLight = Cast<UDirectionalLightComponent>(It->GetLightComponent());
			break;
		}
	}
	if (!SkyLight.IsValid())
	{
		for (TActorIterator<ASkyLight> It(World); It; ++It)
		{
			SkyLight = It->GetLightComponent();
			break;
		}
	}
	for (TActorIterator<AExponentialHeightFog> It(World); It; ++It)
	{
		Fog = It->GetComponent();
		break;
	}
	if (!Fog.IsValid())
	{
		FActorSpawnParameters Params;
		Params.Name = TEXT("WolfRuntimeHeightFog");
		if (AExponentialHeightFog* NewFog = World->SpawnActor<AExponentialHeightFog>(FVector::ZeroVector, FRotator::ZeroRotator, Params))
		{
			Fog = NewFog->GetComponent();
			Fog->SetVolumetricFog(true);
		}
	}
	BaseSunIntensity = SunLight.IsValid() ? SunLight->Intensity : 0.f;
	BaseSkyIntensity = SkyLight.IsValid() ? SkyLight->Intensity : 0.f;
	if (Fog.IsValid())
	{
		Fog->SetVolumetricFog(true);
	}
	UE_LOG(LogWolf, Log, TEXT("Environment: sun=%s sky=%s fog=%s nightlights=%d"),
		CesiumSunSky.IsValid() ? TEXT("CesiumSunSky") : (SunLight.IsValid() ? TEXT("DirectionalLight") : TEXT("none")),
		SkyLight.IsValid() ? TEXT("yes") : TEXT("no"), Fog.IsValid() ? TEXT("yes") : TEXT("no"), NightLights.Num());
}

void UWolfEnvironmentSubsystem::Tick(float DeltaTime)
{
	const int32 PrevHour = FMath::FloorToInt(TimeOfDay);
	TimeOfDay += DeltaTime * TimeScale / 3600.f;
	if (TimeOfDay >= 24.f)
	{
		TimeOfDay -= 24.f;
		const FDateTime Next = FDateTime(Year, Month, Day) + FTimespan::FromDays(1.0);
		Year = Next.GetYear();
		Month = Next.GetMonth();
		Day = Next.GetDay();
	}
	if (FMath::FloorToInt(TimeOfDay) != PrevHour)
	{
		MaybeChime(PrevHour);
	}

	// Moving the sun is cheap but Lumen likes stability: update every ~20 game seconds.
	if (FMath::Abs(TimeOfDay - LastAppliedTime) > 0.005f)
	{
		ApplySun();
	}

	if (BlendAlpha < 1.f)
	{
		BlendAlpha = BlendDuration > 0.f ? FMath::Min(BlendAlpha + DeltaTime / BlendDuration, 1.f) : 1.f;
		Current = FWolfWeatherState::Lerp(FromState, ToState, FMath::SmoothStep(0.f, 1.f, BlendAlpha));
		ApplyWeather(Current);
	}
	else if (RainComponent && Current.RainIntensity > 0.f)
	{
		ApplyWeather(Current); // keep the rain attached to the active camera
	}
}

// ---------------------------------------------------------------------------
// Time of day
// ---------------------------------------------------------------------------
void UWolfEnvironmentSubsystem::SetTimeOfDay(float Hours)
{
	TimeOfDay = FMath::Fmod(FMath::Fmod(Hours, 24.f) + 24.f, 24.f);
	ApplySun();
}

void UWolfEnvironmentSubsystem::SetDate(int32 InYear, int32 InMonth, int32 InDay)
{
	if (FDateTime::Validate(InYear, InMonth, InDay, 0, 0, 0, 0))
	{
		Year = InYear;
		Month = InMonth;
		Day = InDay;
		ApplySun();
	}
}

FString UWolfEnvironmentSubsystem::GetClockString() const
{
	const int32 H = FMath::FloorToInt(TimeOfDay);
	const int32 M = FMath::FloorToInt((TimeOfDay - H) * 60.f);
	const int32 H12 = H % 12 == 0 ? 12 : H % 12;
	return FString::Printf(TEXT("%d:%02d %s"), H12, M, H < 12 ? TEXT("AM") : TEXT("PM"));
}

void UWolfEnvironmentSubsystem::ApplySun()
{
	LastAppliedTime = TimeOfDay;
	const FWolfGeoOrigin O = UWolfGeoLibrary::GetOrigin();

	// Local clock -> UTC.
	const double Offset = WolfSolar::RaleighUtcOffset(Year, Month, Day, TimeOfDay);
	const FDateTime LocalMidnight(Year, Month, Day);
	const FDateTime Utc = LocalMidnight + FTimespan::FromHours(TimeOfDay - Offset);
	double Az = 0.0, El = 0.0;
	WolfSolar::SunPosition(Utc, O.Latitude, O.Longitude, Az, El);
	SunAzimuth = static_cast<float>(Az);
	SunElevation = static_cast<float>(El);

	if (AActor* Sky = CesiumSunSky.Get())
	{
		// Cesium SunSky computes the sun itself from the georeference; give it the clock.
		SetNumber(Sky, TEXT("SolarTime"), TimeOfDay);
		SetNumber(Sky, TEXT("Day"), Day);
		SetNumber(Sky, TEXT("Month"), Month);
		SetNumber(Sky, TEXT("Year"), Year);
		SetNumber(Sky, TEXT("TimeZone"), -5.0);
		SetBool(Sky, TEXT("UseDaylightSavingTime"), true);
		if (UFunction* Update = Sky->FindFunction(TEXT("UpdateSun")))
		{
			if (Update->NumParms == 0)
			{
				Sky->ProcessEvent(Update, nullptr);
			}
		}
	}
	else if (UDirectionalLightComponent* Light = SunLight.Get())
	{
		// Light travels away from the sun: heading azimuth+180, pointing down by the elevation.
		const double Yaw = UWolfGeoLibrary::HeadingToYaw(Az + 180.0);
		Light->SetWorldRotation(FRotator(-El, Yaw, 0.0));
	}
	UpdateNightLights();
}

void UWolfEnvironmentSubsystem::UpdateNightLights()
{
	const bool bShouldBeOn = bNightLightsOn ? SunElevation < -1.5f : SunElevation < -2.5f; // hysteresis
	if (bShouldBeOn == bNightLightsOn)
	{
		return;
	}
	bNightLightsOn = bShouldBeOn;
	for (const TWeakObjectPtr<ULightComponent>& L : NightLights)
	{
		if (L.IsValid())
		{
			L->SetVisibility(bNightLightsOn);
		}
	}
	if (WeatherMPC)
	{
		if (UMaterialParameterCollectionInstance* Inst = GetWorld()->GetParameterCollectionInstance(WeatherMPC))
		{
			Inst->SetScalarParameterValue(TEXT("NightLights"), bNightLightsOn ? 1.f : 0.f);
		}
	}
}

void UWolfEnvironmentSubsystem::MaybeChime(int32 PreviousHour)
{
	USoundBase* Chime = Cast<USoundBase>(GetDefault<UWolfProjectSettings>()->BelltowerChime.TryLoad());
	const UGameInstance* GI = GetWorld()->GetGameInstance();
	const UWolfPOISubsystem* POIs = GI ? GI->GetSubsystem<UWolfPOISubsystem>() : nullptr;
	if (!Chime || !POIs)
	{
		return;
	}
	FWolfPOI Tower;
	if (POIs->FindPOI(TEXT("belltower"), Tower))
	{
		UGameplayStatics::PlaySoundAtLocation(this, Chime, POIs->GetAnchorLocation(Tower) + FVector(0, 0, 3000));
	}
}

// ---------------------------------------------------------------------------
// Weather
// ---------------------------------------------------------------------------
void UWolfEnvironmentSubsystem::SetWeather(EWolfWeather NewWeather, float BlendSeconds)
{
	if (NewWeather == EWolfWeather::Count)
	{
		return;
	}
	Weather = NewWeather;
	FromState = Current;
	ToState = FWolfWeatherState::Preset(NewWeather);
	BlendDuration = BlendSeconds;
	BlendAlpha = 0.f;
	if (BlendSeconds <= 0.f)
	{
		BlendAlpha = 1.f;
		Current = ToState;
		ApplyWeather(Current);
	}
}

void UWolfEnvironmentSubsystem::ApplyWeather(const FWolfWeatherState& S)
{
	UWorld* World = GetWorld();
	if (UExponentialHeightFogComponent* F = Fog.Get())
	{
		F->SetFogDensity(S.FogDensity);
	}
	if (UDirectionalLightComponent* Sun = SunLight.Get())
	{
		Sun->SetIntensity(BaseSunIntensity * S.SunScale);
	}
	if (USkyLightComponent* Sky = SkyLight.Get())
	{
		Sky->SetIntensity(BaseSkyIntensity * S.SkyScale);
	}
	if (WeatherMPC)
	{
		if (UMaterialParameterCollectionInstance* Inst = World->GetParameterCollectionInstance(WeatherMPC))
		{
			Inst->SetScalarParameterValue(TEXT("Wetness"), S.Wetness);
			Inst->SetScalarParameterValue(TEXT("CloudCoverage"), S.CloudCoverage);
			Inst->SetScalarParameterValue(TEXT("RainIntensity"), S.RainIntensity);
			Inst->SetScalarParameterValue(TEXT("FogAmount"), S.FogDensity);
		}
	}

	// Rain follows the active camera (character or photo-mode camera).
	APlayerCameraManager* Cam = UGameplayStatics::GetPlayerCameraManager(World, 0);
	if (S.RainIntensity > 0.01f && Cam)
	{
		if (!RainComponent || !RainComponent->IsActive() || RainComponent->GetAttachParent() != Cam->GetRootComponent())
		{
			if (UNiagaraSystem* Rain = Cast<UNiagaraSystem>(GetDefault<UWolfProjectSettings>()->RainSystem.TryLoad()))
			{
				if (RainComponent)
				{
					RainComponent->DestroyComponent();
				}
				RainComponent = UNiagaraFunctionLibrary::SpawnSystemAttached(Rain, Cam->GetRootComponent(), NAME_None,
					FVector(0, 0, 600), FRotator::ZeroRotator, EAttachLocation::KeepRelativeOffset, false);
			}
		}
		if (RainComponent)
		{
			RainComponent->SetVariableFloat(TEXT("RainIntensity"), S.RainIntensity);
		}
	}
	else if (RainComponent)
	{
		RainComponent->Deactivate();
		RainComponent = nullptr;
	}
}
