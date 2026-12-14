#pragma once

#include "CoreMinimal.h"
#include "Engine/DeveloperSettings.h"
#include "WolfProjectSettings.generated.h"

class UDataTable;

/**
 * Project-wide Wolfpack City settings (Project Settings > Game > Wolfpack City).
 * Stored in Config/DefaultGame.ini under [/Script/WolfpackCity.WolfProjectSettings].
 */
UCLASS(Config = Game, DefaultConfig, meta = (DisplayName = "Wolfpack City"))
class WOLFPACKCITY_API UWolfProjectSettings : public UDeveloperSettings
{
	GENERATED_BODY()

public:
	UWolfProjectSettings();

	virtual FName GetCategoryName() const override { return TEXT("Game"); }

	/** World origin latitude (Memorial Belltower). Overridden at runtime by the level's CesiumGeoreference. */
	UPROPERTY(Config, EditAnywhere, Category = "Georeference")
	double OriginLatitude = 35.786290;

	UPROPERTY(Config, EditAnywhere, Category = "Georeference")
	double OriginLongitude = -78.663780;

	/** WGS84 ellipsoidal height of Unreal Z = 0, in metres. */
	UPROPERTY(Config, EditAnywhere, Category = "Georeference")
	double OriginHeight = 75.0;

	/** Prefer the CesiumGeoreference in the loaded level over the values above. */
	UPROPERTY(Config, EditAnywhere, Category = "Georeference")
	bool bSyncOriginFromCesium = true;

	/** Character spawned for the player. Falls back to AWolfCharacter if the asset is missing. */
	UPROPERTY(Config, EditAnywhere, Category = "Player", meta = (MetaClass = "/Script/WolfpackCity.WolfCharacter"))
	FSoftClassPath PlayerCharacterClass;

	/** POI to spawn at when the level has no PlayerStart (and for 'tp home'). */
	UPROPERTY(Config, EditAnywhere, Category = "Player")
	FString DefaultSpawnPOI = TEXT("belltower");

	/** Spawn at the last saved position instead of the PlayerStart (Phase 8). */
	UPROPERTY(Config, EditAnywhere, Category = "Player")
	bool bRestoreLastPosition = false;

	/** Seconds between autosaves of the player's position. 0 disables autosave. */
	UPROPERTY(Config, EditAnywhere, Category = "Player")
	float AutosaveIntervalSeconds = 30.f;

	/** DataTable built by Tools/editor/spawn_pois.py. When missing, pois.json is read directly. */
	UPROPERTY(Config, EditAnywhere, Category = "Data", meta = (AllowedClasses = "/Script/Engine.DataTable"))
	FSoftObjectPath POIDataTable;

	/** Spawn interactable POI markers at runtime when the level has none. */
	UPROPERTY(Config, EditAnywhere, Category = "Data")
	bool bAutoSpawnPOIMarkers = true;

	/** Directories searched (in order) for pois.json / minimap.json. Relative to the project dir. */
	UPROPERTY(Config, EditAnywhere, Category = "Data")
	TArray<FString> DataDirectories;

	/** Optional weather material parameter collection (scalars: Wetness, CloudCoverage, RainIntensity, FogAmount). */
	UPROPERTY(Config, EditAnywhere, Category = "Environment", meta = (AllowedClasses = "/Script/Engine.MaterialParameterCollection"))
	FSoftObjectPath WeatherParameterCollection;

	/** Optional Niagara rain system attached to the camera (user parameter: RainIntensity). */
	UPROPERTY(Config, EditAnywhere, Category = "Environment", meta = (AllowedClasses = "/Script/Niagara.NiagaraSystem"))
	FSoftObjectPath RainSystem;

	/** Optional Belltower chime sound, played on the hour at the Belltower. */
	UPROPERTY(Config, EditAnywhere, Category = "Environment", meta = (AllowedClasses = "/Script/Engine.SoundBase"))
	FSoftObjectPath BelltowerChime;

	/** Game minutes per real second / 60, i.e. 1 = real time, 24 = a day per hour. */
	UPROPERTY(Config, EditAnywhere, Category = "Environment", meta = (ClampMin = "0"))
	float DefaultTimeScale = 24.f;

	/** Local Raleigh clock time the game starts at (hours, 0-24). Negative = use the real current time. */
	UPROPERTY(Config, EditAnywhere, Category = "Environment")
	float StartTimeOfDay = 16.5f;

	/** Resolve every DataDirectories entry for FileName and return the first that exists. */
	FString FindDataFile(const FString& FileName) const;
};
