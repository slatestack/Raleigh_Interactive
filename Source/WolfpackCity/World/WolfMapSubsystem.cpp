#include "World/WolfMapSubsystem.h"
#include "World/WolfGeoLibrary.h"
#include "World/WolfPOISubsystem.h"
#include "Core/WolfProjectSettings.h"
#include "WolfpackCity.h"
#include "Engine/GameInstance.h"
#include "Algo/Reverse.h"
#include "Misc/FileHelper.h"
#include "Dom/JsonObject.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

namespace
{
	// Flat [x0, y0, x1, y1, ...] ENU metres -> Unreal cm 2D.
	void ReadFlat(const TSharedPtr<FJsonObject>& O, TArray<FVector2D>& Out, FBox2D& OutBounds)
	{
		const TArray<TSharedPtr<FJsonValue>>* P = nullptr;
		if (!O->TryGetArrayField(TEXT("p"), P))
		{
			return;
		}
		Out.Reserve(P->Num() / 2);
		for (int32 I = 0; I + 1 < P->Num(); I += 2)
		{
			const FVector2D V((*P)[I]->AsNumber() * 100.0, -(*P)[I + 1]->AsNumber() * 100.0);
			Out.Add(V);
			OutBounds += V;
		}
	}

	EWolfMapLayer AreaLayer(const FString& Kind)
	{
		if (Kind == TEXT("water")) return EWolfMapLayer::Water;
		if (Kind == TEXT("plaza")) return EWolfMapLayer::Plaza;
		if (Kind == TEXT("sport")) return EWolfMapLayer::Sport;
		if (Kind == TEXT("woods")) return EWolfMapLayer::Woods;
		if (Kind == TEXT("parking")) return EWolfMapLayer::Parking;
		return EWolfMapLayer::Green;
	}

	double Cross(const FVector2D& A, const FVector2D& B, const FVector2D& C)
	{
		return (B.X - A.X) * (C.Y - A.Y) - (B.Y - A.Y) * (C.X - A.X);
	}

	double DistToSegment(const FVector2D& P, const FVector2D& A, const FVector2D& B)
	{
		const FVector2D AB = B - A;
		const double L2 = AB.SizeSquared();
		const double T = L2 > 0 ? FMath::Clamp(FVector2D::DotProduct(P - A, AB) / L2, 0.0, 1.0) : 0.0;
		return FVector2D::Distance(P, A + AB * T);
	}
}

void UWolfMapSubsystem::Initialize(FSubsystemCollectionBase& Collection)
{
	Collection.InitializeDependency<UWolfPOISubsystem>();
	Super::Initialize(Collection);
	Reload();
}

bool UWolfMapSubsystem::Reload()
{
	Lines.Reset();
	Polygons.Reset();
	Bounds = FBox2D(ForceInit);

	const FString File = GetDefault<UWolfProjectSettings>()->FindDataFile(TEXT("minimap.json"));
	FString Text;
	if (File.IsEmpty() || !FFileHelper::LoadFileToString(Text, *File))
	{
		UE_LOG(LogWolf, Warning, TEXT("minimap.json not found; minimap shows landmarks only. Run Tools/pipeline/build_all.py."));
		return false;
	}
	TSharedPtr<FJsonObject> Root;
	if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Text), Root) || !Root.IsValid())
	{
		UE_LOG(LogWolf, Error, TEXT("Could not parse %s"), *File);
		return false;
	}

	auto ReadLines = [&](const TCHAR* Field, EWolfMapLayer Layer)
	{
		const TArray<TSharedPtr<FJsonValue>>* Arr = nullptr;
		if (!Root->TryGetArrayField(Field, Arr)) return;
		for (const TSharedPtr<FJsonValue>& V : *Arr)
		{
			const TSharedPtr<FJsonObject> O = V->AsObject();
			if (!O.IsValid()) continue;
			FWolfMapLine L;
			L.Layer = Layer;
			ReadFlat(O, L.Points, L.Bounds);
			double W = 3.0;
			O->TryGetNumberField(TEXT("w"), W);
			L.WidthM = static_cast<float>(W);
			O->TryGetStringField(TEXT("n"), L.Name);
			if (L.Points.Num() >= 2)
			{
				Bounds += L.Bounds;
				Lines.Add(MoveTemp(L));
			}
		}
	};
	auto ReadPolys = [&](const TCHAR* Field, bool bBuildings)
	{
		const TArray<TSharedPtr<FJsonValue>>* Arr = nullptr;
		if (!Root->TryGetArrayField(Field, Arr)) return;
		for (const TSharedPtr<FJsonValue>& V : *Arr)
		{
			const TSharedPtr<FJsonObject> O = V->AsObject();
			if (!O.IsValid()) continue;
			FWolfMapPolygon P;
			ReadFlat(O, P.Ring, P.Bounds);
			if (P.Ring.Num() >= 2 && P.Ring[0].Equals(P.Ring.Last(), 1.0))
			{
				P.Ring.Pop();
			}
			if (P.Ring.Num() < 3) continue;
			O->TryGetStringField(TEXT("n"), P.Name);
			if (bBuildings)
			{
				P.Layer = EWolfMapLayer::Building;
				double H = 0.0;
				O->TryGetNumberField(TEXT("h"), H);
				P.HeightM = static_cast<float>(H);
			}
			else
			{
				FString Kind;
				O->TryGetStringField(TEXT("k"), Kind);
				P.Layer = AreaLayer(Kind);
			}
			Triangulate(P.Ring, P.Triangles);
			Bounds += P.Bounds;
			Polygons.Add(MoveTemp(P));
		}
	};

	ReadPolys(TEXT("areas"), false);
	ReadPolys(TEXT("buildings"), true);
	ReadLines(TEXT("paths"), EWolfMapLayer::Path);
	ReadLines(TEXT("rail"), EWolfMapLayer::Rail);
	ReadLines(TEXT("roads"), EWolfMapLayer::Road);
	UE_LOG(LogWolf, Log, TEXT("Minimap: %d lines, %d polygons from %s"), Lines.Num(), Polygons.Num(), *File);
	return true;
}

FString UWolfMapSubsystem::GetLocationName(const FVector& WorldLocation) const
{
	const FVector2D P(WorldLocation.X, WorldLocation.Y);

	// Inside a named building beats inside a named area (smallest area wins).
	const FWolfMapPolygon* Best = nullptr;
	for (const FWolfMapPolygon& Poly : Polygons)
	{
		if (Poly.Name.IsEmpty() || !Poly.Bounds.IsInside(P) || !PointInPolygon(P, Poly.Ring))
		{
			continue;
		}
		const bool bBetter = !Best
			|| (Poly.Layer == EWolfMapLayer::Building && Best->Layer != EWolfMapLayer::Building)
			|| (Poly.Layer == Best->Layer && Poly.Bounds.GetArea() < Best->Bounds.GetArea());
		if (bBetter)
		{
			Best = &Poly;
		}
	}
	if (Best)
	{
		return Best->Name;
	}

	if (const UWolfPOISubsystem* POIs = GetGameInstance()->GetSubsystem<UWolfPOISubsystem>())
	{
		FWolfPOI POI;
		float Dist = 0.f;
		if (POIs->FindNearest(WorldLocation, 12000.f, POI, Dist))
		{
			return POI.Data.DisplayName;
		}
	}

	double BestRoad = 3000.0; // 30 m
	FString RoadName;
	for (const FWolfMapLine& L : Lines)
	{
		if (L.Name.IsEmpty() || !L.Bounds.ExpandBy(BestRoad).IsInside(P))
		{
			continue;
		}
		for (int32 I = 0; I + 1 < L.Points.Num(); ++I)
		{
			const double D = DistToSegment(P, L.Points[I], L.Points[I + 1]);
			if (D < BestRoad)
			{
				BestRoad = D;
				RoadName = L.Name;
			}
		}
	}
	if (!RoadName.IsEmpty())
	{
		return RoadName;
	}
	return TEXT("NC State");
}

bool UWolfMapSubsystem::PointInPolygon(const FVector2D& P, const TArray<FVector2D>& Ring)
{
	bool bInside = false;
	for (int32 I = 0, J = Ring.Num() - 1; I < Ring.Num(); J = I++)
	{
		const FVector2D& A = Ring[I];
		const FVector2D& B = Ring[J];
		if ((A.Y > P.Y) != (B.Y > P.Y) && P.X < (B.X - A.X) * (P.Y - A.Y) / (B.Y - A.Y) + A.X)
		{
			bInside = !bInside;
		}
	}
	return bInside;
}

void UWolfMapSubsystem::Triangulate(const TArray<FVector2D>& Ring, TArray<int32>& OutIndices)
{
	// Ear clipping; fine for building footprints (tens of vertices).
	OutIndices.Reset();
	const int32 N = Ring.Num();
	if (N < 3)
	{
		return;
	}
	TArray<int32> Idx;
	Idx.Reserve(N);
	double Area = 0.0;
	for (int32 I = 0; I < N; ++I)
	{
		Idx.Add(I);
		const FVector2D& A = Ring[I];
		const FVector2D& B = Ring[(I + 1) % N];
		Area += A.X * B.Y - B.X * A.Y;
	}
	if (Area < 0)
	{
		Algo::Reverse(Idx); // make counter-clockwise
	}
	int32 Guard = 0;
	while (Idx.Num() > 3 && Guard++ < N * N)
	{
		bool bClipped = false;
		for (int32 I = 0; I < Idx.Num(); ++I)
		{
			const int32 I0 = Idx[(I + Idx.Num() - 1) % Idx.Num()], I1 = Idx[I], I2 = Idx[(I + 1) % Idx.Num()];
			const FVector2D &A = Ring[I0], &B = Ring[I1], &C = Ring[I2];
			if (Cross(A, B, C) <= 0)
			{
				continue; // reflex
			}
			bool bEar = true;
			for (int32 K : Idx)
			{
				if (K == I0 || K == I1 || K == I2) continue;
				const FVector2D& Q = Ring[K];
				if (Cross(A, B, Q) >= 0 && Cross(B, C, Q) >= 0 && Cross(C, A, Q) >= 0)
				{
					bEar = false;
					break;
				}
			}
			if (bEar)
			{
				OutIndices.Append({ I0, I1, I2 });
				Idx.RemoveAt(I);
				bClipped = true;
				break;
			}
		}
		if (!bClipped)
		{
			break; // degenerate polygon: draw what we have
		}
	}
	if (Idx.Num() == 3)
	{
		OutIndices.Append({ Idx[0], Idx[1], Idx[2] });
	}
}
