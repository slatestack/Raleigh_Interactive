#pragma once

#include "CoreMinimal.h"
#include "GameFramework/SaveGame.h"
#include "WolfSaveGame.generated.h"

/** Last position (stored geodetically, so it survives origin changes), clock and weather. */
UCLASS()
class WOLFPACKCITY_API UWolfSaveGame : public USaveGame
{
	GENERATED_BODY()

public:
	UPROPERTY() bool bHasPosition = false;
	UPROPERTY() double Latitude = 0.0;
	UPROPERTY() double Longitude = 0.0;
	/** Feet height, WGS84 ellipsoidal metres. */
	UPROPERTY() double Height = 0.0;
	/** Compass heading the player faced. */
	UPROPERTY() float Heading = 0.f;
	UPROPERTY() float TimeOfDay = 16.5f;
	UPROPERTY() float TimeScale = 24.f;
	UPROPERTY() uint8 Weather = 0;
	UPROPERTY() FDateTime SavedAtUtc;
};
