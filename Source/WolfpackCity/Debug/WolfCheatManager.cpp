#include "Debug/WolfCheatManager.h"
#include "Player/WolfCharacter.h"
#include "Player/WolfPlayerController.h"

void UWolfCheatManager::Fly()
{
	const AWolfPlayerController* PC = Cast<AWolfPlayerController>(GetOuterAPlayerController());
	if (AWolfCharacter* C = PC ? PC->GetWolfCharacter() : nullptr)
	{
		C->SetFlyMode(true);
		return;
	}
	Super::Fly();
}

void UWolfCheatManager::Walk()
{
	const AWolfPlayerController* PC = Cast<AWolfPlayerController>(GetOuterAPlayerController());
	if (AWolfCharacter* C = PC ? PC->GetWolfCharacter() : nullptr)
	{
		C->SetFlyMode(false);
		return;
	}
	Super::Walk();
}
