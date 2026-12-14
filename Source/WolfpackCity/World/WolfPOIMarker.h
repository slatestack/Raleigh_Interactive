#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "World/WolfInteractable.h"
#include "World/WolfPOITypes.h"
#include "WolfPOIMarker.generated.h"

class USphereComponent;
class UStaticMeshComponent;
class UTextRenderComponent;

/**
 * A landmark marker: an interactable plaque at the POI anchor, plus a tall debug
 * beam and label (hidden until 'showpois 1') used to check alignment against the
 * Google tiles. Spawned by Tools/editor/spawn_pois.py or at runtime by the game mode.
 */
UCLASS()
class WOLFPACKCITY_API AWolfPOIMarker : public AActor, public IWolfInteractable
{
	GENERATED_BODY()

public:
	AWolfPOIMarker();

	/** Row name in DT_POIs / id in pois.json. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "POI")
	FName POIId;

	/** Re-trace for the ground at BeginPlay (Google tiles stream in after load). */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "POI")
	bool bSnapToGround = true;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "POI")
	FWolfPOI POI;

	UFUNCTION(BlueprintCallable, Category = "POI")
	void SetDebugVisible(bool bVisible);

	/** Toggle every marker's debug beam in the world. */
	static void SetAllDebugVisible(UWorld* World, bool bVisible);
	static bool AreDebugMarkersVisible() { return bDebugVisible; }

	/** Ground Z found under the marker (cm), or false while tiles are still streaming. */
	bool GetGroundZ(double& OutZ) const;

	// IWolfInteractable
	virtual FText GetInteractionPrompt_Implementation() const override;
	virtual void Interact_Implementation(APawn* InstigatorPawn) override;

protected:
	virtual void BeginPlay() override;
	virtual void OnConstruction(const FTransform& Transform) override;

private:
	void TrySnap();
	void RefreshPOI();

	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<USphereComponent> InteractionSphere;

	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<UStaticMeshComponent> Beam;

	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<UTextRenderComponent> Label;

	FTimerHandle SnapTimer;
	int32 SnapAttempts = 0;
	bool bGrounded = false;
	double GroundZ = 0.0;

	static bool bDebugVisible;
};
