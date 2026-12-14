#pragma once

#include "CoreMinimal.h"
#include "Subsystems/GameInstanceSubsystem.h"
#include "WolfMapSubsystem.generated.h"

/** Minimap layers (data/processed/minimap.json), in Unreal cm on the XY plane. */
enum class EWolfMapLayer : uint8
{
	Road,
	Path,
	Rail,
	Building,
	Green,
	Water,
	Plaza,
	Sport,
	Woods,
	Parking,
};

struct FWolfMapLine
{
	TArray<FVector2D> Points;
	FBox2D Bounds = FBox2D(ForceInit);
	float WidthM = 3.f;
	EWolfMapLayer Layer = EWolfMapLayer::Road;
	FString Name;
};

struct FWolfMapPolygon
{
	TArray<FVector2D> Ring;
	/** Triangle index list into Ring (ear clipping at load), for filled drawing. */
	TArray<int32> Triangles;
	FBox2D Bounds = FBox2D(ForceInit);
	EWolfMapLayer Layer = EWolfMapLayer::Building;
	FString Name;
	float HeightM = 0.f;
};

/**
 * Loads the OSM-drawn minimap data once and answers "where am I?" queries
 * (the HUD's location name and the map screen).
 */
UCLASS()
class WOLFPACKCITY_API UWolfMapSubsystem : public UGameInstanceSubsystem
{
	GENERATED_BODY()

public:
	virtual void Initialize(FSubsystemCollectionBase& Collection) override;

	UFUNCTION(BlueprintCallable, Category = "Wolf|Map")
	bool Reload();

	UFUNCTION(BlueprintPure, Category = "Wolf|Map")
	bool HasData() const { return Lines.Num() + Polygons.Num() > 0; }

	/** Named building or area under the point, else nearest landmark, else nearest named road. */
	UFUNCTION(BlueprintCallable, Category = "Wolf|Map")
	FString GetLocationName(const FVector& WorldLocation) const;

	const TArray<FWolfMapLine>& GetLines() const { return Lines; }
	const TArray<FWolfMapPolygon>& GetPolygons() const { return Polygons; }
	FBox2D GetBounds() const { return Bounds; }

	static bool PointInPolygon(const FVector2D& P, const TArray<FVector2D>& Ring);
	static void Triangulate(const TArray<FVector2D>& Ring, TArray<int32>& OutIndices);

private:
	TArray<FWolfMapLine> Lines;
	TArray<FWolfMapPolygon> Polygons;
	FBox2D Bounds = FBox2D(ForceInit);
};
