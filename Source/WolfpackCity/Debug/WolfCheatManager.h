#pragma once

#include "CoreMinimal.h"
#include "GameFramework/CheatManager.h"
#include "WolfCheatManager.generated.h"

/**
 * Overrides the engine's 'fly' and 'walk' cheats so they use AWolfCharacter's
 * no-clip flight and streamed-ground landing. All other Wolfpack City debug
 * commands are console commands in WolfConsoleCommands.cpp ('wolfhelp' lists them).
 */
UCLASS()
class WOLFPACKCITY_API UWolfCheatManager : public UCheatManager
{
	GENERATED_BODY()

public:
	virtual void Fly() override;
	virtual void Walk() override;
};
