#pragma once

#include "CoreMinimal.h"

/** Sun position and Raleigh clock helpers (NOAA solar position algorithm, ~0.01 deg). */
namespace WolfSolar
{
	/** Azimuth (deg, 0 = north, clockwise) and elevation (deg above horizon) for a UTC instant. */
	WOLFPACKCITY_API void SunPosition(const FDateTime& Utc, double LatitudeDeg, double LongitudeDeg, double& OutAzimuthDeg, double& OutElevationDeg);

	/** True when US Eastern daylight time applies at this local standard-time instant. */
	WOLFPACKCITY_API bool IsUSEasternDST(int32 Year, int32 Month, int32 Day, double LocalHours);

	/** UTC offset in hours for Raleigh (America/New_York) on a given local date/time: -4 or -5. */
	WOLFPACKCITY_API double RaleighUtcOffset(int32 Year, int32 Month, int32 Day, double LocalHours);
}
