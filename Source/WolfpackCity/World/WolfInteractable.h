#pragma once

#include "CoreMinimal.h"
#include "UObject/Interface.h"
#include "WolfInteractable.generated.h"

UINTERFACE(MinimalAPI, Blueprintable)
class UWolfInteractable : public UInterface
{
	GENERATED_BODY()
};

/** Anything the player can use with Interact (E / gamepad X): plaques, fast-travel posts. */
class WOLFPACKCITY_API IWolfInteractable
{
	GENERATED_BODY()

public:
	/** Short prompt shown on the HUD, e.g. "Read plaque: Memorial Belltower". */
	UFUNCTION(BlueprintNativeEvent, BlueprintCallable, Category = "Wolf|Interact")
	FText GetInteractionPrompt() const;

	UFUNCTION(BlueprintNativeEvent, BlueprintCallable, Category = "Wolf|Interact")
	void Interact(APawn* InstigatorPawn);
};
