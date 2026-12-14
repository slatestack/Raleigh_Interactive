#pragma once

#include "CoreMinimal.h"
#include "Subsystems/GameInstanceSubsystem.h"
#include "World/WolfPOITypes.h"
#include "WolfPOISubsystem.generated.h"

/**
 * Landmark registry at runtime: loads DT_POIs (or pois.json), resolves names and
 * aliases for 'tp', and converts POIs to Unreal locations through UWolfGeoLibrary.
 */
UCLASS()
class WOLFPACKCITY_API UWolfPOISubsystem : public UGameInstanceSubsystem
{
	GENERATED_BODY()

public:
	virtual void Initialize(FSubsystemCollectionBase& Collection) override;

	/** (Re)load from the DataTable in project settings, falling back to pois.json. Returns the count. */
	UFUNCTION(BlueprintCallable, Category = "Wolf|POI")
	int32 Reload();

	const TArray<FWolfPOI>& GetPOIs() const { return POIs; }

	UFUNCTION(BlueprintPure, Category = "Wolf|POI")
	TArray<FWolfPOI> GetAllPOIs() const { return POIs; }

	/** Id, alias, then case-insensitive name/prefix/substring match. */
	UFUNCTION(BlueprintCallable, Category = "Wolf|POI")
	bool FindPOI(const FString& Query, FWolfPOI& OutPOI) const;

	/**
	 * Where to put the player for this POI. When the POI has no elevation the Z is
	 * the origin height, and bOutHasElevation is false: the caller should snap to ground.
	 */
	UFUNCTION(BlueprintPure, Category = "Wolf|POI")
	FVector GetSpawnLocation(const FWolfPOI& POI, bool& bOutHasElevation) const;

	/** Unreal yaw that matches the POI's compass spawn heading. */
	UFUNCTION(BlueprintPure, Category = "Wolf|POI")
	float GetSpawnYaw(const FWolfPOI& POI) const;

	/** The landmark's own position (map label / marker), Z at its elevation if known. */
	UFUNCTION(BlueprintPure, Category = "Wolf|POI")
	FVector GetAnchorLocation(const FWolfPOI& POI) const;

	/** Nearest POI anchor within MaxDistanceCm (2D). */
	UFUNCTION(BlueprintCallable, Category = "Wolf|POI")
	bool FindNearest(const FVector& Location, float MaxDistanceCm, FWolfPOI& OutPOI, float& OutDistanceCm) const;

	/** Where the data came from, for 'pois' and the HUD. */
	UFUNCTION(BlueprintPure, Category = "Wolf|POI")
	FString GetSourceDescription() const { return SourceDescription; }

private:
	bool LoadFromDataTable();
	bool LoadFromJson();

	UPROPERTY()
	TArray<FWolfPOI> POIs;

	FString SourceDescription;
};
