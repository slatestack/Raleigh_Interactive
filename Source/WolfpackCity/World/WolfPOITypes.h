#pragma once

#include "CoreMinimal.h"
#include "Engine/DataTable.h"
#include "WolfPOITypes.generated.h"

/**
 * One landmark from the registry (data/processed/pois.json -> DT_POIs).
 * The DataTable row name is the POI id (e.g. "belltower").
 */
USTRUCT(BlueprintType)
struct WOLFPACKCITY_API FWolfPOIRow : public FTableRowBase
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "POI")
	FString DisplayName;

	/** Spawn point latitude (degrees). */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "POI")
	double Latitude = 0.0;

	/** Spawn point longitude (degrees). */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "POI")
	double Longitude = 0.0;

	/** Ground at the spawn point, WGS84 ellipsoidal metres. Only valid when bHasElevation. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "POI")
	double ElevationM = 0.0;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "POI")
	bool bHasElevation = false;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "POI")
	FString Area;

	/** Hero-zone priority: 1 = first. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "POI")
	int32 Priority = 3;

	/** Compass heading to face after teleporting (0 = north, clockwise). */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "POI")
	float SpawnYaw = 0.f;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "POI")
	TArray<FString> Aliases;

	/** Plaque text shown on Interact. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "POI")
	FString Notes;

	/** The landmark itself (building centroid / node), used for map labels and markers. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "POI")
	double AnchorLatitude = 0.0;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "POI")
	double AnchorLongitude = 0.0;

	/** "osm" when resolved from OpenStreetMap, "fallback" for hand estimates. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "POI")
	FString Source;
};

/** A loaded POI: the row plus its id. */
USTRUCT(BlueprintType)
struct WOLFPACKCITY_API FWolfPOI
{
	GENERATED_BODY()

	UPROPERTY(BlueprintReadOnly, Category = "POI")
	FName Id;

	UPROPERTY(BlueprintReadOnly, Category = "POI")
	FWolfPOIRow Data;
};
