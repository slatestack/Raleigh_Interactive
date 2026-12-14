#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "WolfGameMode.generated.h"

/**
 * Sets up the player (AWolfCharacter or BP_WolfCharacter, AWolfPlayerController,
 * AWolfHUD), syncs the geo origin from the level's CesiumGeoreference, spawns POI
 * markers if the level has none, and autosaves the player's position.
 */
UCLASS()
class WOLFPACKCITY_API AWolfGameMode : public AGameModeBase
{
	GENERATED_BODY()

public:
	AWolfGameMode();

	virtual void InitGame(const FString& MapName, const FString& Options, FString& ErrorMessage) override;
	virtual void StartPlay() override;
	virtual void RestartPlayer(AController* NewPlayer) override;
	virtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;

	/** Spawn an AWolfPOIMarker at every POI that does not have one yet. Returns how many were spawned. */
	UFUNCTION(BlueprintCallable, Category = "Wolf")
	int32 SpawnMissingPOIMarkers();

private:
	void Autosave();

	FTimerHandle AutosaveTimer;
};
