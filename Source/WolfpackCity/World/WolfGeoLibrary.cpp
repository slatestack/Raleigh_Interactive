#include "World/WolfGeoLibrary.h"
#include "Core/WolfProjectSettings.h"
#include "WolfpackCity.h"
#include "Engine/World.h"
#include "Engine/Engine.h"
#include "EngineUtils.h"
#include "UObject/UnrealType.h"

namespace WolfGeo
{
	constexpr double A = 6378137.0;
	constexpr double F = 1.0 / 298.257223563;
	constexpr double B = A * (1.0 - F);
	constexpr double E2 = F * (2.0 - F);
	constexpr double EP2 = E2 / (1.0 - E2);

	static bool GOriginInitialised = false;
	static FWolfGeoOrigin GOrigin;

	struct FFrame
	{
		FVector Ecef0;
		// Rows: east, north, up unit vectors in ECEF.
		FVector East, North, Up;
	};

	static FFrame MakeFrame(const FWolfGeoOrigin& O)
	{
		const double Lat = FMath::DegreesToRadians(O.Latitude);
		const double Lon = FMath::DegreesToRadians(O.Longitude);
		const double SL = FMath::Sin(Lat), CL = FMath::Cos(Lat), SO = FMath::Sin(Lon), CO = FMath::Cos(Lon);
		FFrame Fr;
		Fr.Ecef0 = UWolfGeoLibrary::GeodeticToEcef(O.Latitude, O.Longitude, O.Height);
		Fr.East = FVector(-SO, CO, 0.0);
		Fr.North = FVector(-SL * CO, -SL * SO, CL);
		Fr.Up = FVector(CL * CO, CL * SO, SL);
		return Fr;
	}

	static const FWolfGeoOrigin& Origin()
	{
		if (!GOriginInitialised)
		{
			const UWolfProjectSettings* S = GetDefault<UWolfProjectSettings>();
			GOrigin.Latitude = S->OriginLatitude;
			GOrigin.Longitude = S->OriginLongitude;
			GOrigin.Height = S->OriginHeight;
			GOriginInitialised = true;
		}
		return GOrigin;
	}

	static bool ReadNumber(UObject* Obj, FName Name, double& Out)
	{
		FProperty* P = Obj->GetClass()->FindPropertyByName(Name);
		if (const FDoubleProperty* D = CastField<FDoubleProperty>(P))
		{
			Out = D->GetPropertyValue_InContainer(Obj);
			return true;
		}
		if (const FFloatProperty* Fl = CastField<FFloatProperty>(P))
		{
			Out = Fl->GetPropertyValue_InContainer(Obj);
			return true;
		}
		return false;
	}
}

FWolfGeoOrigin UWolfGeoLibrary::GetOrigin()
{
	return WolfGeo::Origin();
}

void UWolfGeoLibrary::SetOrigin(const FWolfGeoOrigin& NewOrigin)
{
	WolfGeo::Origin();
	WolfGeo::GOrigin = NewOrigin;
}

bool UWolfGeoLibrary::SyncOriginFromWorld(const UObject* WorldContextObject)
{
	UWorld* World = GEngine ? GEngine->GetWorldFromContextObject(WorldContextObject, EGetWorldErrorMode::ReturnNull) : nullptr;
	if (!World || !GetDefault<UWolfProjectSettings>()->bSyncOriginFromCesium)
	{
		return false;
	}
	for (TActorIterator<AActor> It(World); It; ++It)
	{
		AActor* Actor = *It;
		if (!Actor->GetClass()->GetName().Contains(TEXT("CesiumGeoreference")))
		{
			continue;
		}
		FWolfGeoOrigin O = GetOrigin();
		const bool bOk = WolfGeo::ReadNumber(Actor, TEXT("OriginLatitude"), O.Latitude)
			&& WolfGeo::ReadNumber(Actor, TEXT("OriginLongitude"), O.Longitude)
			&& WolfGeo::ReadNumber(Actor, TEXT("OriginHeight"), O.Height);
		if (bOk)
		{
			SetOrigin(O);
			UE_LOG(LogWolf, Log, TEXT("Origin synced from %s: %.6f, %.6f, %.2f m"), *Actor->GetName(), O.Latitude, O.Longitude, O.Height);
			return true;
		}
		UE_LOG(LogWolf, Warning, TEXT("Found %s but could not read its origin properties; using project settings."), *Actor->GetName());
	}
	return false;
}

FVector UWolfGeoLibrary::GeodeticToEcef(double LatDeg, double LonDeg, double Height)
{
	const double Lat = FMath::DegreesToRadians(LatDeg);
	const double Lon = FMath::DegreesToRadians(LonDeg);
	const double SL = FMath::Sin(Lat), CL = FMath::Cos(Lat);
	const double N = WolfGeo::A / FMath::Sqrt(1.0 - WolfGeo::E2 * SL * SL);
	return FVector((N + Height) * CL * FMath::Cos(Lon), (N + Height) * CL * FMath::Sin(Lon), (N * (1.0 - WolfGeo::E2) + Height) * SL);
}

void UWolfGeoLibrary::EcefToGeodetic(const FVector& Ecef, double& OutLatDeg, double& OutLonDeg, double& OutHeight)
{
	using namespace WolfGeo;
	const double X = Ecef.X, Y = Ecef.Y, Z = Ecef.Z;
	const double Lon = FMath::Atan2(Y, X);
	const double P = FMath::Sqrt(X * X + Y * Y);
	const double Theta = FMath::Atan2(Z * A, P * B);
	double Lat = FMath::Atan2(Z + EP2 * B * FMath::Pow(FMath::Sin(Theta), 3.0), P - E2 * A * FMath::Pow(FMath::Cos(Theta), 3.0));
	double H = 0.0;
	for (int32 I = 0; I < 2; ++I)
	{
		const double SL = FMath::Sin(Lat);
		const double N = A / FMath::Sqrt(1.0 - E2 * SL * SL);
		H = P / FMath::Cos(Lat) - N;
		Lat = FMath::Atan2(Z, P * (1.0 - E2 * N / (N + H)));
	}
	const double SL = FMath::Sin(Lat);
	const double N = A / FMath::Sqrt(1.0 - E2 * SL * SL);
	H = P / FMath::Cos(Lat) - N;
	OutLatDeg = FMath::RadiansToDegrees(Lat);
	OutLonDeg = FMath::RadiansToDegrees(Lon);
	OutHeight = H;
}

FVector UWolfGeoLibrary::GeodeticToUnreal(double Latitude, double Longitude, double Height)
{
	const WolfGeo::FFrame Fr = WolfGeo::MakeFrame(WolfGeo::Origin());
	const FVector D = GeodeticToEcef(Latitude, Longitude, Height) - Fr.Ecef0;
	return EnuMetresToUnreal(FVector::DotProduct(D, Fr.East), FVector::DotProduct(D, Fr.North), FVector::DotProduct(D, Fr.Up));
}

FVector UWolfGeoLibrary::UnrealToGeodetic(const FVector& UnrealLocation)
{
	const WolfGeo::FFrame Fr = WolfGeo::MakeFrame(WolfGeo::Origin());
	const FVector Enu = UnrealToEnuMetres(UnrealLocation);
	const FVector Ecef = Fr.Ecef0 + Fr.East * Enu.X + Fr.North * Enu.Y + Fr.Up * Enu.Z;
	double Lat, Lon, H;
	EcefToGeodetic(Ecef, Lat, Lon, H);
	return FVector(Lon, Lat, H);
}

FString UWolfGeoLibrary::FormatLatLon(double Latitude, double Longitude)
{
	return FString::Printf(TEXT("%.5f %s, %.5f %s"), FMath::Abs(Latitude), Latitude >= 0 ? TEXT("N") : TEXT("S"),
		FMath::Abs(Longitude), Longitude >= 0 ? TEXT("E") : TEXT("W"));
}
