#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "WolfEnvironmentSubsystem.generated.h"

class UDirectionalLightComponent;
class USkyLightComponent;
class UExponentialHeightFogComponent;
class UMaterialParameterCollection;
class UNiagaraComponent;
class ULightComponent;

UENUM(BlueprintType)
enum class EWolfWeather : uint8
{
	Clear,
	Overcast,
	Rain,
	Fog,
	Count UMETA(Hidden),
};

/** Values a weather preset drives; blended linearly between presets. */
USTRUCT(BlueprintType)
struct FWolfWeatherState
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Weather") float FogDensity = 0.004f;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Weather") float CloudCoverage = 0.25f;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Weather") float Wetness = 0.f;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Weather") float RainIntensity = 0.f;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Weather") float SunScale = 1.f;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Weather") float SkyScale = 1.f;

	static FWolfWeatherState Lerp(const FWolfWeatherState& A, const FWolfWeatherState& B, float T);
	static FWolfWeatherState Preset(EWolfWeather Weather);
};

/**
 * Time of day tied to the real sun over Raleigh (with a speed multiplier) and
 * weather presets (clear, overcast, rain, fog). Drives Cesium SunSky when the
 * level has one, otherwise the first directional light. Also switches lights on
 * actors tagged "WolfNightLight" at dusk and rings the Belltower on the hour.
 */
UCLASS()
class WOLFPACKCITY_API UWolfEnvironmentSubsystem : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
	virtual void OnWorldBeginPlay(UWorld& InWorld) override;
	virtual void Tick(float DeltaTime) override;
	virtual TStatId GetStatId() const override;

	/** Local Raleigh clock time, hours 0-24. */
	UFUNCTION(BlueprintCallable, Category = "Wolf|Environment")
	void SetTimeOfDay(float Hours);

	UFUNCTION(BlueprintPure, Category = "Wolf|Environment")
	float GetTimeOfDay() const { return TimeOfDay; }

	UFUNCTION(BlueprintCallable, Category = "Wolf|Environment")
	void SetDate(int32 InYear, int32 InMonth, int32 InDay);

	/** 1 = real time, 60 = an hour per minute. 0 freezes the clock. */
	UFUNCTION(BlueprintCallable, Category = "Wolf|Environment")
	void SetTimeScale(float Scale) { TimeScale = FMath::Max(Scale, 0.f); }

	UFUNCTION(BlueprintPure, Category = "Wolf|Environment")
	float GetTimeScale() const { return TimeScale; }

	UFUNCTION(BlueprintCallable, Category = "Wolf|Environment")
	void SetWeather(EWolfWeather NewWeather, float BlendSeconds = 10.f);

	UFUNCTION(BlueprintPure, Category = "Wolf|Environment")
	EWolfWeather GetWeather() const { return Weather; }

	UFUNCTION(BlueprintPure, Category = "Wolf|Environment")
	float GetSunElevation() const { return SunElevation; }

	UFUNCTION(BlueprintPure, Category = "Wolf|Environment")
	float GetSunAzimuth() const { return SunAzimuth; }

	/** "4:30 PM" */
	UFUNCTION(BlueprintPure, Category = "Wolf|Environment")
	FString GetClockString() const;

	/** Re-find sun, sky light, fog and night lights (after editing the level). */
	UFUNCTION(BlueprintCallable, Category = "Wolf|Environment")
	void DiscoverActors();

	static FString WeatherToString(EWolfWeather W);
	static bool WeatherFromString(const FString& S, EWolfWeather& Out);

private:
	void ApplySun();
	void ApplyWeather(const FWolfWeatherState& State);
	void UpdateNightLights();
	void MaybeChime(int32 PreviousHour);

	float TimeOfDay = 16.5f;
	int32 Year = 2026;
	int32 Month = 9;
	int32 Day = 15;
	float TimeScale = 24.f;
	float SunElevation = 30.f;
	float SunAzimuth = 220.f;
	float LastAppliedTime = -100.f;

	EWolfWeather Weather = EWolfWeather::Clear;
	FWolfWeatherState FromState;
	FWolfWeatherState ToState;
	FWolfWeatherState Current;
	float BlendAlpha = 1.f;
	float BlendDuration = 0.f;

	TWeakObjectPtr<AActor> CesiumSunSky;
	TWeakObjectPtr<UDirectionalLightComponent> SunLight;
	TWeakObjectPtr<USkyLightComponent> SkyLight;
	TWeakObjectPtr<UExponentialHeightFogComponent> Fog;
	float BaseSunIntensity = 0.f;
	float BaseSkyIntensity = 0.f;

	UPROPERTY(Transient) TObjectPtr<UMaterialParameterCollection> WeatherMPC;
	UPROPERTY(Transient) TObjectPtr<UNiagaraComponent> RainComponent;
	TArray<TWeakObjectPtr<ULightComponent>> NightLights;
	bool bNightLightsOn = false;
};
