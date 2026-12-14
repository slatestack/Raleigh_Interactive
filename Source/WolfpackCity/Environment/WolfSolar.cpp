#include "Environment/WolfSolar.h"

namespace
{
	int32 NthSunday(int32 Year, int32 Month, int32 N)
	{
		// FDateTime::GetDayOfWeek: Monday = 0 ... Sunday = 6.
		const FDateTime First(Year, Month, 1);
		const int32 Dow = static_cast<int32>(First.GetDayOfWeek());
		const int32 FirstSunday = 1 + (6 - Dow + 7) % 7;
		return FirstSunday + 7 * (N - 1);
	}
}

namespace WolfSolar
{
	bool IsUSEasternDST(int32 Year, int32 Month, int32 Day, double LocalHours)
	{
		// Second Sunday in March 02:00 to first Sunday in November 02:00.
		if (Month < 3 || Month > 11) return false;
		if (Month > 3 && Month < 11) return true;
		if (Month == 3)
		{
			const int32 Start = NthSunday(Year, 3, 2);
			return Day > Start || (Day == Start && LocalHours >= 2.0);
		}
		const int32 End = NthSunday(Year, 11, 1);
		return Day < End || (Day == End && LocalHours < 2.0);
	}

	double RaleighUtcOffset(int32 Year, int32 Month, int32 Day, double LocalHours)
	{
		return IsUSEasternDST(Year, Month, Day, LocalHours) ? -4.0 : -5.0;
	}

	void SunPosition(const FDateTime& Utc, double LatitudeDeg, double LongitudeDeg, double& OutAzimuthDeg, double& OutElevationDeg)
	{
		const double JulianDay = Utc.GetJulianDay();
		const double T = (JulianDay - 2451545.0) / 36525.0;

		const double L0 = FMath::Fmod(280.46646 + T * (36000.76983 + T * 0.0003032), 360.0);
		const double M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
		const double E = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
		const double Mr = FMath::DegreesToRadians(M);
		const double C = FMath::Sin(Mr) * (1.914602 - T * (0.004817 + 0.000014 * T))
			+ FMath::Sin(2 * Mr) * (0.019993 - 0.000101 * T) + FMath::Sin(3 * Mr) * 0.000289;
		const double TrueLong = L0 + C;
		const double Omega = 125.04 - 1934.136 * T;
		const double Lambda = TrueLong - 0.00569 - 0.00478 * FMath::Sin(FMath::DegreesToRadians(Omega));
		const double Eps0 = 23.0 + (26.0 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60.0) / 60.0;
		const double Eps = Eps0 + 0.00256 * FMath::Cos(FMath::DegreesToRadians(Omega));
		const double Decl = FMath::Asin(FMath::Sin(FMath::DegreesToRadians(Eps)) * FMath::Sin(FMath::DegreesToRadians(Lambda)));

		const double Y = FMath::Square(FMath::Tan(FMath::DegreesToRadians(Eps) / 2.0));
		const double L0r = FMath::DegreesToRadians(L0);
		const double EqTime = 4.0 * FMath::RadiansToDegrees(Y * FMath::Sin(2 * L0r) - 2 * E * FMath::Sin(Mr)
			+ 4 * E * Y * FMath::Sin(Mr) * FMath::Cos(2 * L0r) - 0.5 * Y * Y * FMath::Sin(4 * L0r) - 1.25 * E * E * FMath::Sin(2 * Mr));

		const double UtcMinutes = Utc.GetHour() * 60.0 + Utc.GetMinute() + Utc.GetSecond() / 60.0 + Utc.GetMillisecond() / 60000.0;
		double TrueSolarMinutes = FMath::Fmod(UtcMinutes + EqTime + 4.0 * LongitudeDeg, 1440.0);
		if (TrueSolarMinutes < 0) TrueSolarMinutes += 1440.0;
		const double HourAngle = FMath::DegreesToRadians(TrueSolarMinutes / 4.0 - 180.0);

		const double Lat = FMath::DegreesToRadians(LatitudeDeg);
		const double CosZenith = FMath::Clamp(FMath::Sin(Lat) * FMath::Sin(Decl) + FMath::Cos(Lat) * FMath::Cos(Decl) * FMath::Cos(HourAngle), -1.0, 1.0);
		const double Zenith = FMath::Acos(CosZenith);
		OutElevationDeg = 90.0 - FMath::RadiansToDegrees(Zenith);

		const double AzDenom = FMath::Cos(Lat) * FMath::Sin(Zenith);
		double Az = 0.0;
		if (FMath::Abs(AzDenom) > 1e-6)
		{
			const double CosAz = FMath::Clamp((FMath::Sin(Lat) * FMath::Cos(Zenith) - FMath::Sin(Decl)) / AzDenom, -1.0, 1.0);
			Az = 180.0 - FMath::RadiansToDegrees(FMath::Acos(CosAz));
			if (HourAngle > 0)
			{
				Az = 360.0 - Az; // afternoon: sun west of the meridian
			}
		}
		OutAzimuthDeg = FMath::Fmod(Az + 360.0, 360.0);
	}
}
