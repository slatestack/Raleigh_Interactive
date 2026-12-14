#include "World/WolfPOISubsystem.h"
#include "World/WolfGeoLibrary.h"
#include "Core/WolfProjectSettings.h"
#include "WolfpackCity.h"
#include "Engine/DataTable.h"
#include "Misc/FileHelper.h"
#include "Dom/JsonObject.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

void UWolfPOISubsystem::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);
	Reload();
}

int32 UWolfPOISubsystem::Reload()
{
	POIs.Reset();
	if (!LoadFromDataTable() && !LoadFromJson())
	{
		SourceDescription = TEXT("none (run Tools/pipeline/build_all.py)");
		UE_LOG(LogWolf, Warning, TEXT("No POIs loaded: DT_POIs and pois.json are both missing."));
	}
	POIs.Sort([](const FWolfPOI& A, const FWolfPOI& B)
	{
		return A.Data.Priority != B.Data.Priority ? A.Data.Priority < B.Data.Priority : A.Data.DisplayName < B.Data.DisplayName;
	});
	UE_LOG(LogWolf, Log, TEXT("Loaded %d POIs from %s"), POIs.Num(), *SourceDescription);
	return POIs.Num();
}

bool UWolfPOISubsystem::LoadFromDataTable()
{
	const FSoftObjectPath& Path = GetDefault<UWolfProjectSettings>()->POIDataTable;
	if (Path.IsNull())
	{
		return false;
	}
	UDataTable* Table = Cast<UDataTable>(Path.TryLoad());
	if (!Table || Table->GetRowStruct() != FWolfPOIRow::StaticStruct())
	{
		return false;
	}
	Table->ForeachRow<FWolfPOIRow>(TEXT("WolfPOIs"), [this](const FName& Key, const FWolfPOIRow& Row)
	{
		FWolfPOI& P = POIs.AddDefaulted_GetRef();
		P.Id = Key;
		P.Data = Row;
	});
	SourceDescription = Path.ToString();
	return POIs.Num() > 0;
}

bool UWolfPOISubsystem::LoadFromJson()
{
	const FString File = GetDefault<UWolfProjectSettings>()->FindDataFile(TEXT("pois.json"));
	FString Text;
	if (File.IsEmpty() || !FFileHelper::LoadFileToString(Text, *File))
	{
		return false;
	}
	TSharedPtr<FJsonObject> Root;
	if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Text), Root) || !Root.IsValid())
	{
		UE_LOG(LogWolf, Error, TEXT("Could not parse %s"), *File);
		return false;
	}
	const TArray<TSharedPtr<FJsonValue>>* Items = nullptr;
	if (!Root->TryGetArrayField(TEXT("pois"), Items))
	{
		return false;
	}
	for (const TSharedPtr<FJsonValue>& V : *Items)
	{
		const TSharedPtr<FJsonObject> O = V->AsObject();
		if (!O.IsValid())
		{
			continue;
		}
		FWolfPOI& P = POIs.AddDefaulted_GetRef();
		P.Id = FName(*O->GetStringField(TEXT("id")));
		FWolfPOIRow& R = P.Data;
		R.DisplayName = O->GetStringField(TEXT("name"));
		R.Latitude = O->GetNumberField(TEXT("lat"));
		R.Longitude = O->GetNumberField(TEXT("lon"));
		double Elev = 0.0;
		R.bHasElevation = O->TryGetNumberField(TEXT("elevation_m"), Elev);
		R.ElevationM = Elev;
		O->TryGetStringField(TEXT("area"), R.Area);
		O->TryGetNumberField(TEXT("priority"), R.Priority);
		double Yaw = 0.0;
		O->TryGetNumberField(TEXT("spawn_yaw"), Yaw);
		R.SpawnYaw = static_cast<float>(Yaw);
		O->TryGetStringArrayField(TEXT("aliases"), R.Aliases);
		O->TryGetStringField(TEXT("notes"), R.Notes);
		O->TryGetStringField(TEXT("source"), R.Source);
		if (!O->TryGetNumberField(TEXT("anchor_lat"), R.AnchorLatitude)) { R.AnchorLatitude = R.Latitude; }
		if (!O->TryGetNumberField(TEXT("anchor_lon"), R.AnchorLongitude)) { R.AnchorLongitude = R.Longitude; }
	}
	SourceDescription = File;
	return POIs.Num() > 0;
}

bool UWolfPOISubsystem::FindPOI(const FString& Query, FWolfPOI& OutPOI) const
{
	const FString Q = Query.TrimStartAndEnd();
	if (Q.IsEmpty())
	{
		return false;
	}
	auto Matches = [&](TFunctionRef<bool(const FWolfPOI&)> Pred) -> bool
	{
		for (const FWolfPOI& P : POIs)
		{
			if (Pred(P))
			{
				OutPOI = P;
				return true;
			}
		}
		return false;
	};
	return Matches([&](const FWolfPOI& P) { return P.Id.ToString().Equals(Q, ESearchCase::IgnoreCase); })
		|| Matches([&](const FWolfPOI& P) { return P.Data.Aliases.ContainsByPredicate([&](const FString& A) { return A.Equals(Q, ESearchCase::IgnoreCase); }); })
		|| Matches([&](const FWolfPOI& P) { return P.Data.DisplayName.Equals(Q, ESearchCase::IgnoreCase); })
		|| Matches([&](const FWolfPOI& P) { return P.Id.ToString().StartsWith(Q, ESearchCase::IgnoreCase) || P.Data.DisplayName.StartsWith(Q, ESearchCase::IgnoreCase); })
		|| Matches([&](const FWolfPOI& P) { return P.Data.DisplayName.Contains(Q, ESearchCase::IgnoreCase); });
}

FVector UWolfPOISubsystem::GetSpawnLocation(const FWolfPOI& POI, bool& bOutHasElevation) const
{
	bOutHasElevation = POI.Data.bHasElevation;
	const double H = POI.Data.bHasElevation ? POI.Data.ElevationM : UWolfGeoLibrary::GetOrigin().Height;
	return UWolfGeoLibrary::GeodeticToUnreal(POI.Data.Latitude, POI.Data.Longitude, H);
}

float UWolfPOISubsystem::GetSpawnYaw(const FWolfPOI& POI) const
{
	return static_cast<float>(UWolfGeoLibrary::HeadingToYaw(POI.Data.SpawnYaw));
}

FVector UWolfPOISubsystem::GetAnchorLocation(const FWolfPOI& POI) const
{
	const double H = POI.Data.bHasElevation ? POI.Data.ElevationM : UWolfGeoLibrary::GetOrigin().Height;
	return UWolfGeoLibrary::GeodeticToUnreal(POI.Data.AnchorLatitude, POI.Data.AnchorLongitude, H);
}

bool UWolfPOISubsystem::FindNearest(const FVector& Location, float MaxDistanceCm, FWolfPOI& OutPOI, float& OutDistanceCm) const
{
	double Best = MaxDistanceCm;
	bool bFound = false;
	for (const FWolfPOI& P : POIs)
	{
		const double D = FVector::Dist2D(Location, GetAnchorLocation(P));
		if (D < Best)
		{
			Best = D;
			OutPOI = P;
			bFound = true;
		}
	}
	OutDistanceCm = static_cast<float>(Best);
	return bFound;
}
