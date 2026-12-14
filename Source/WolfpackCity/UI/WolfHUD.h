#pragma once

#include "CoreMinimal.h"
#include "GameFramework/HUD.h"
#include "World/WolfPOITypes.h"
#include "WolfHUD.generated.h"

class UCanvas;
class UCanvasRenderTarget2D;
class UWolfMapSubsystem;
class UWolfPOISubsystem;

/**
 * Canvas HUD (no UMG assets needed): compass, rotating OSM-drawn minimap,
 * location name, interaction prompt, plaques, toasts, the full-screen map with
 * fast travel, photo-mode hints, the perf overlay and the attribution line.
 */
UCLASS()
class WOLFPACKCITY_API AWolfHUD : public AHUD
{
	GENERATED_BODY()

public:
	AWolfHUD();

	virtual void BeginPlay() override;
	virtual void DrawHUD() override;

	UFUNCTION(BlueprintCallable, Category = "Wolf|HUD")
	void ShowMessage(const FString& Message, float Seconds = 3.f);

	UFUNCTION(BlueprintCallable, Category = "Wolf|HUD")
	void ShowPlaque(const FString& Title, const FString& Body);

	UFUNCTION(BlueprintCallable, Category = "Wolf|HUD")
	void HidePlaque() { bPlaqueVisible = false; }

	bool IsPlaqueVisible() const { return bPlaqueVisible; }

	void SetMapOpen(bool bOpen);
	bool IsMapOpen() const { return bMapOpen; }
	void MoveMapSelection(int32 Delta);
	bool GetSelectedPOI(FWolfPOI& Out) const;
	void ZoomMap(float Direction);

	void SetPhotoMode(bool bEnable) { bPhotoMode = bEnable; bHUDHidden = false; }
	void SetHUDHidden(bool bHidden) { bHUDHidden = bHidden; }
	bool IsHUDHidden() const { return bHUDHidden; }

	UFUNCTION(BlueprintCallable, Category = "Wolf|HUD")
	void SetPerfOverlay(bool bShow) { bShowPerf = bShow; }
	bool IsPerfOverlayVisible() const { return bShowPerf; }

	UFUNCTION(BlueprintCallable, Category = "Wolf|HUD")
	void SetMinimapVisible(bool bShow) { bShowMinimap = bShow; }

	/** Attribution shown at all times (ODbL / USGS); Cesium draws the Google credits itself. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Wolf|HUD")
	FString AttributionText = TEXT("Map data © OpenStreetMap contributors  |  Elevation: USGS 3DEP");

	/** Minimap half-width in metres at zoom 1. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Wolf|HUD")
	float MinimapRadiusM = 180.f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Wolf|HUD")
	float MinimapSizePx = 260.f;

private:
	struct FMapView
	{
		FVector2D CenterWorld;   // Unreal cm
		float RotationDeg = 0.f; // screen rotation applied to world
		float CmPerPixel = 100.f;
		FVector2D ScreenCenter;
		FVector2D HalfSize;      // pixels
		bool bLabels = false;

		FVector2D ToScreen(const FVector2D& World) const;
	};

	UFUNCTION()
	void RenderMinimapTarget(UCanvas* InCanvas, int32 Width, int32 Height);

	void DrawMapContents(UCanvas* C, const FMapView& View);
	void DrawPlayerArrow(UCanvas* C, const FVector2D& At, float ScreenAngleDeg, float Size, const FLinearColor& Color);
	void DrawCompass();
	void DrawMinimap();
	void DrawLocationAndClock();
	void DrawPrompt();
	void DrawPlaque();
	void DrawMessages();
	void DrawMapScreen();
	void DrawPhotoHints();
	void DrawPerf();
	void DrawAttribution();
	void DrawPanel(float X, float Y, float W, float H, float Alpha = 0.55f);
	void DrawTextShadowed(const FString& Text, const FLinearColor& Color, float X, float Y, UFont* Font, float Scale = 1.f);

	FVector GetViewLocation() const;
	float GetViewYaw() const;
	UWolfMapSubsystem* MapData() const;
	UWolfPOISubsystem* POIData() const;

	UPROPERTY(Transient)
	TObjectPtr<UCanvasRenderTarget2D> MinimapTarget;

	struct FMessage
	{
		FString Text;
		double ExpireTime;
	};
	TArray<FMessage> Messages;

	bool bPlaqueVisible = false;
	FString PlaqueTitle;
	FString PlaqueBody;
	double PlaqueExpire = 0.0;

	bool bMapOpen = false;
	int32 MapSelection = 0;
	FVector2D MapCenter = FVector2D::ZeroVector;
	float MapCmPerPixel = 300.f;
	float MinimapZoom = 1.f;

	bool bPhotoMode = false;
	bool bHUDHidden = false;
	bool bShowPerf = false;
	bool bShowMinimap = true;

	FString CachedLocationName;
	double NextLocationUpdate = 0.0;
	double NextMinimapUpdate = 0.0;
	float SmoothedFrameMs = 16.6f;
};
