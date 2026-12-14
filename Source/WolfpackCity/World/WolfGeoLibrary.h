#pragma once

#include "CoreMinimal.h"
#include "Kismet/BlueprintFunctionLibrary.h"
#include "WolfGeoLibrary.generated.h"

/**
 * Geodetic <-> Unreal conversion around the world origin (Memorial Belltower).
 *
 * Matches Cesium's georeference (origin placement = cartographic origin):
 *   Unreal X = east * 100, Unreal Y = -north * 100, Unreal Z = up * 100  (cm)
 * where east/north/up is the exact local tangent frame on the WGS84 ellipsoid.
 * The Python pipeline (Tools/pipeline/geo.py) uses the same maths.
 */
USTRUCT(BlueprintType)
struct WOLFPACKCITY_API FWolfGeoOrigin
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Geo")
	double Latitude = 35.786290;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Geo")
	double Longitude = -78.663780;

	/** WGS84 ellipsoidal height in metres. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Geo")
	double Height = 75.0;
};

UCLASS()
class WOLFPACKCITY_API UWolfGeoLibrary : public UBlueprintFunctionLibrary
{
	GENERATED_BODY()

public:
	/** Current origin (project settings, or the CesiumGeoreference after SyncOriginFromWorld). */
	UFUNCTION(BlueprintPure, Category = "Wolf|Geo")
	static FWolfGeoOrigin GetOrigin();

	UFUNCTION(BlueprintCallable, Category = "Wolf|Geo")
	static void SetOrigin(const FWolfGeoOrigin& NewOrigin);

	/** Reads OriginLatitude/Longitude/Height from the level's CesiumGeoreference, if any. Returns true if found. */
	UFUNCTION(BlueprintCallable, Category = "Wolf|Geo", meta = (WorldContext = "WorldContextObject"))
	static bool SyncOriginFromWorld(const UObject* WorldContextObject);

	/** Latitude/longitude (degrees) and ellipsoidal height (m) -> Unreal world location (cm). */
	UFUNCTION(BlueprintPure, Category = "Wolf|Geo")
	static FVector GeodeticToUnreal(double Latitude, double Longitude, double Height);

	/** Unreal world location (cm) -> X = longitude, Y = latitude, Z = ellipsoidal height (m). */
	UFUNCTION(BlueprintPure, Category = "Wolf|Geo")
	static FVector UnrealToGeodetic(const FVector& UnrealLocation);

	/** Pipeline local ENU metres -> Unreal cm. */
	UFUNCTION(BlueprintPure, Category = "Wolf|Geo")
	static FVector EnuMetresToUnreal(double East, double North, double Up) { return FVector(East * 100.0, -North * 100.0, Up * 100.0); }

	/** Unreal cm -> ENU metres. */
	UFUNCTION(BlueprintPure, Category = "Wolf|Geo")
	static FVector UnrealToEnuMetres(const FVector& L) { return FVector(L.X / 100.0, -L.Y / 100.0, L.Z / 100.0); }

	/** Compass heading (0 = north, clockwise) -> Unreal yaw (0 = +X = east). */
	UFUNCTION(BlueprintPure, Category = "Wolf|Geo")
	static double HeadingToYaw(double HeadingDegrees) { return FRotator::NormalizeAxis(HeadingDegrees - 90.0); }

	/** Unreal yaw -> compass heading in [0, 360). */
	UFUNCTION(BlueprintPure, Category = "Wolf|Geo")
	static double YawToHeading(double Yaw) { return FMath::Fmod(FMath::Fmod(Yaw + 90.0, 360.0) + 360.0, 360.0); }

	/** "35.78629 N, 78.66378 W" */
	UFUNCTION(BlueprintPure, Category = "Wolf|Geo")
	static FString FormatLatLon(double Latitude, double Longitude);

	// Raw WGS84 helpers.
	static FVector GeodeticToEcef(double LatDeg, double LonDeg, double Height);
	static void EcefToGeodetic(const FVector& Ecef, double& OutLatDeg, double& OutLonDeg, double& OutHeight);
};
