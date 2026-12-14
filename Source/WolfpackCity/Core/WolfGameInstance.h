#pragma once

#include "CoreMinimal.h"
#include "Engine/GameInstance.h"
#include "WolfGameInstance.generated.h"

class UWolfSaveGame;
class AWolfCharacter;

UCLASS()
class WOLFPACKCITY_API UWolfGameInstance : public UGameInstance
{
	GENERATED_BODY()

public:
	static const FString SaveSlot;

	/** Write the player's position, the clock and the weather to the save slot. */
	UFUNCTION(BlueprintCallable, Category = "Wolf|Save")
	bool SaveProgress();

	/** The save on disk, or null. */
	UFUNCTION(BlueprintCallable, Category = "Wolf|Save")
	UWolfSaveGame* LoadProgress() const;

	/** Apply a save to the running world (teleport + clock + weather). */
	UFUNCTION(BlueprintCallable, Category = "Wolf|Save")
	bool RestoreProgress(bool bPosition = true, bool bEnvironment = true);
};
