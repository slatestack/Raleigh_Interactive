#include "World/WolfRoadSpline.h"
#include "World/WolfGeoLibrary.h"
#include "Components/SplineComponent.h"
#include "DrawDebugHelpers.h"
#include "Engine/World.h"
#include "EngineUtils.h"

AWolfRoadSpline::AWolfRoadSpline()
{
	PrimaryActorTick.bCanEverTick = false;
	Spline = CreateDefaultSubobject<USplineComponent>(TEXT("Spline"));
	RootComponent = Spline;
	Spline->SetMobility(EComponentMobility::Static);
	Spline->bDrawDebug = true;
}

void AWolfRoadSpline::SetPointsFromEnuMetres(const TArray<FVector>& EnuPoints, bool bHasZ)
{
	if (EnuPoints.Num() < 2)
	{
		return;
	}
	// Pivot at the first point keeps World Partition cell assignment sensible.
	const FVector First = UWolfGeoLibrary::EnuMetresToUnreal(EnuPoints[0].X, EnuPoints[0].Y, bHasZ ? EnuPoints[0].Z : 0.0);
	SetActorLocation(First);
	Spline->ClearSplinePoints(false);
	for (const FVector& P : EnuPoints)
	{
		const FVector W = UWolfGeoLibrary::EnuMetresToUnreal(P.X, P.Y, bHasZ ? P.Z : 0.0);
		Spline->AddSplinePoint(W, ESplineCoordinateSpace::World, false);
	}
	// OSM ways are polylines: keep corners sharp so curbs and building edges line up.
	for (int32 I = 0; I < Spline->GetNumberOfSplinePoints(); ++I)
	{
		Spline->SetSplinePointType(I, ESplinePointType::Linear, false);
	}
	Spline->UpdateSpline();
}

int32 AWolfRoadSpline::DrapeToGround()
{
	UWorld* World = GetWorld();
	if (!World)
	{
		return 0;
	}
	int32 Moved = 0;
	FCollisionQueryParams Params(SCENE_QUERY_STAT(WolfDrape), true, this);
	for (int32 I = 0; I < Spline->GetNumberOfSplinePoints(); ++I)
	{
		const FVector P = Spline->GetLocationAtSplinePoint(I, ESplineCoordinateSpace::World);
		FHitResult Hit;
		if (World->LineTraceSingleByChannel(Hit, FVector(P.X, P.Y, P.Z + 50000.0), FVector(P.X, P.Y, P.Z - 50000.0), ECC_Visibility, Params))
		{
			Spline->SetLocationAtSplinePoint(I, FVector(P.X, P.Y, Hit.ImpactPoint.Z + 5.0), ESplineCoordinateSpace::World, false);
			++Moved;
		}
	}
	Spline->UpdateSpline();
	return Moved;
}

FColor AWolfRoadSpline::GetDebugColor() const
{
	if (RoadClass == TEXT("path")) return FColor(255, 200, 40);
	if (RoadClass == TEXT("rail")) return FColor(150, 150, 150);
	return FColor(255, 40, 40);
}

void AWolfRoadSpline::DrawAll(UWorld* World, bool bShow)
{
	if (!World)
	{
		return;
	}
	FlushPersistentDebugLines(World);
	if (!bShow)
	{
		return;
	}
	for (TActorIterator<AWolfRoadSpline> It(World); It; ++It)
	{
		const USplineComponent* S = It->Spline;
		const FColor Color = It->GetDebugColor();
		for (int32 I = 0; I + 1 < S->GetNumberOfSplinePoints(); ++I)
		{
			DrawDebugLine(World, S->GetLocationAtSplinePoint(I, ESplineCoordinateSpace::World) + FVector(0, 0, 30),
				S->GetLocationAtSplinePoint(I + 1, ESplineCoordinateSpace::World) + FVector(0, 0, 30), Color, true, -1.f, 0, 15.f);
		}
	}
}
