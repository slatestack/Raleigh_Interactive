#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "WolfRoadSpline.generated.h"

class USplineComponent;

/**
 * An OpenStreetMap road / path / rail centerline as a spline, created by
 * Tools/editor/import_roads.py from data/processed/roads.geojson. Phase 4 PCG
 * spline meshers read these to build roads, sidewalks and brick paths.
 */
UCLASS()
class WOLFPACKCITY_API AWolfRoadSpline : public AActor
{
	GENERATED_BODY()

public:
	AWolfRoadSpline();

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Road")
	TObjectPtr<USplineComponent> Spline;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Road")
	FString OsmId;

	/** "road", "path" or "rail". */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Road")
	FName RoadClass;

	/** OSM highway=* value (footway, residential, primary, ...). */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Road")
	FName Highway;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Road")
	FString StreetName;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Road")
	float WidthM = 3.f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Road")
	FString Surface;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Road")
	bool bBridge = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Road")
	bool bTunnel = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Road")
	int32 Layer = 0;

	/**
	 * Replace the spline with pipeline points (local ENU metres: X east, Y north, Z up).
	 * When bHasZ is false the points are placed at Z = 0 and should be draped.
	 */
	UFUNCTION(BlueprintCallable, Category = "Road")
	void SetPointsFromEnuMetres(const TArray<FVector>& EnuPoints, bool bHasZ);

	/** Line-trace each spline point down onto whatever is loaded (landscape or tiles). Returns points moved. */
	UFUNCTION(BlueprintCallable, CallInEditor, Category = "Road")
	int32 DrapeToGround();

	/** Draw every road spline in the world as debug lines (runtime 'showroads'). */
	static void DrawAll(UWorld* World, bool bShow);

	/** Debug colour for a road class. */
	FColor GetDebugColor() const;
};
