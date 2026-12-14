#include "UI/WolfHUD.h"
#include "Environment/WolfEnvironmentSubsystem.h"
#include "Player/WolfCharacter.h"
#include "World/WolfGeoLibrary.h"
#include "World/WolfInteractable.h"
#include "World/WolfMapSubsystem.h"
#include "World/WolfPOISubsystem.h"
#include "WolfpackCity.h"
#include "CanvasItem.h"
#include "Camera/PlayerCameraManager.h"
#include "Engine/Canvas.h"
#include "Engine/CanvasRenderTarget2D.h"
#include "Engine/Engine.h"
#include "Engine/Font.h"
#include "Engine/GameInstance.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "Misc/App.h"
#include "RenderUtils.h"

namespace WolfHUDStyle
{
	const FLinearColor Text(0.95f, 0.95f, 0.95f);
	const FLinearColor Dim(0.7f, 0.7f, 0.7f);
	const FLinearColor Wolf(0.80f, 0.0f, 0.0f);       // NC State red
	const FLinearColor Panel(0.02f, 0.02f, 0.02f, 0.55f);
	const FLinearColor MapBg(0.09f, 0.10f, 0.11f);
	const FLinearColor Road(0.86f, 0.86f, 0.84f);
	const FLinearColor Path(0.78f, 0.66f, 0.46f);
	const FLinearColor Rail(0.45f, 0.45f, 0.45f);
	const FLinearColor Building(0.46f, 0.23f, 0.19f);  // red brick
	const FLinearColor Green(0.16f, 0.30f, 0.16f);
	const FLinearColor Woods(0.11f, 0.23f, 0.12f);
	const FLinearColor Water(0.14f, 0.29f, 0.48f);
	const FLinearColor Plaza(0.40f, 0.33f, 0.29f);
	const FLinearColor Sport(0.20f, 0.36f, 0.20f);
	const FLinearColor Parking(0.20f, 0.20f, 0.22f);

	FLinearColor ForLayer(EWolfMapLayer L)
	{
		switch (L)
		{
		case EWolfMapLayer::Road: return Road;
		case EWolfMapLayer::Path: return Path;
		case EWolfMapLayer::Rail: return Rail;
		case EWolfMapLayer::Building: return Building;
		case EWolfMapLayer::Water: return Water;
		case EWolfMapLayer::Plaza: return Plaza;
		case EWolfMapLayer::Sport: return Sport;
		case EWolfMapLayer::Woods: return Woods;
		case EWolfMapLayer::Parking: return Parking;
		default: return Green;
		}
	}

	FLinearColor ForPriority(int32 P)
	{
		return P <= 1 ? Wolf : P == 2 ? FLinearColor(0.95f, 0.65f, 0.1f) : FLinearColor(0.6f, 0.75f, 0.95f);
	}
}

AWolfHUD::AWolfHUD()
{
}

void AWolfHUD::BeginPlay()
{
	Super::BeginPlay();
	MinimapTarget = UCanvasRenderTarget2D::CreateCanvasRenderTarget2D(this, UCanvasRenderTarget2D::StaticClass(), 512, 512);
	if (MinimapTarget)
	{
		MinimapTarget->ClearColor = WolfHUDStyle::MapBg;
		MinimapTarget->OnCanvasRenderTargetUpdate.AddDynamic(this, &AWolfHUD::RenderMinimapTarget);
	}
}

UWolfMapSubsystem* AWolfHUD::MapData() const
{
	const UGameInstance* GI = GetGameInstance();
	return GI ? GI->GetSubsystem<UWolfMapSubsystem>() : nullptr;
}

UWolfPOISubsystem* AWolfHUD::POIData() const
{
	const UGameInstance* GI = GetGameInstance();
	return GI ? GI->GetSubsystem<UWolfPOISubsystem>() : nullptr;
}

FVector AWolfHUD::GetViewLocation() const
{
	if (PlayerOwner && PlayerOwner->GetPawn())
	{
		return PlayerOwner->GetPawn()->GetActorLocation();
	}
	return PlayerOwner && PlayerOwner->PlayerCameraManager ? PlayerOwner->PlayerCameraManager->GetCameraLocation() : FVector::ZeroVector;
}

float AWolfHUD::GetViewYaw() const
{
	return PlayerOwner && PlayerOwner->PlayerCameraManager ? PlayerOwner->PlayerCameraManager->GetCameraRotation().Yaw : 0.f;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------
void AWolfHUD::ShowMessage(const FString& Message, float Seconds)
{
	Messages.Add({ Message, FPlatformTime::Seconds() + Seconds });
	if (Messages.Num() > 5)
	{
		Messages.RemoveAt(0);
	}
}

void AWolfHUD::ShowPlaque(const FString& Title, const FString& Body)
{
	PlaqueTitle = Title;
	PlaqueBody = Body;
	bPlaqueVisible = true;
	PlaqueExpire = FPlatformTime::Seconds() + 20.0;
}

void AWolfHUD::SetMapOpen(bool bOpen)
{
	bMapOpen = bOpen;
	if (bOpen)
	{
		const FVector L = GetViewLocation();
		MapCenter = FVector2D(L.X, L.Y);
		// Start the selection on the landmark nearest to the player.
		if (const UWolfPOISubsystem* POIs = POIData())
		{
			double Best = TNumericLimits<double>::Max();
			for (int32 I = 0; I < POIs->GetPOIs().Num(); ++I)
			{
				const double D = FVector::Dist2D(L, POIs->GetAnchorLocation(POIs->GetPOIs()[I]));
				if (D < Best)
				{
					Best = D;
					MapSelection = I;
				}
			}
		}
	}
}

void AWolfHUD::MoveMapSelection(int32 Delta)
{
	const UWolfPOISubsystem* POIs = POIData();
	const int32 N = POIs ? POIs->GetPOIs().Num() : 0;
	if (N > 0)
	{
		MapSelection = (MapSelection + Delta + N) % N;
	}
}

bool AWolfHUD::GetSelectedPOI(FWolfPOI& Out) const
{
	const UWolfPOISubsystem* POIs = POIData();
	if (POIs && POIs->GetPOIs().IsValidIndex(MapSelection))
	{
		Out = POIs->GetPOIs()[MapSelection];
		return true;
	}
	return false;
}

void AWolfHUD::ZoomMap(float Direction)
{
	if (FMath::IsNearlyZero(Direction))
	{
		return;
	}
	const float Factor = Direction > 0.f ? 0.85f : 1.f / 0.85f;
	if (bMapOpen)
	{
		MapCmPerPixel = FMath::Clamp(MapCmPerPixel * Factor, 40.f, 1500.f);
	}
	else
	{
		MinimapZoom = FMath::Clamp(MinimapZoom * Factor, 0.4f, 4.f);
	}
}

// ---------------------------------------------------------------------------
// Map drawing
// ---------------------------------------------------------------------------
FVector2D AWolfHUD::FMapView::ToScreen(const FVector2D& World) const
{
	const FVector2D D = (World - CenterWorld) / CmPerPixel;
	const double R = FMath::DegreesToRadians(RotationDeg);
	const double C = FMath::Cos(R), S = FMath::Sin(R);
	return ScreenCenter + FVector2D(D.X * C - D.Y * S, D.X * S + D.Y * C);
}

void AWolfHUD::DrawMapContents(UCanvas* C, const FMapView& View)
{
	const UWolfMapSubsystem* Map = MapData();
	const double RadiusCm = View.HalfSize.Size() * View.CmPerPixel;
	const FBox2D ViewBox(View.CenterWorld - FVector2D(RadiusCm), View.CenterWorld + FVector2D(RadiusCm));

	if (Map)
	{
		// Filled areas first, then buildings on top.
		TArray<FCanvasUVTri> Tris;
		for (int32 Pass = 0; Pass < 2; ++Pass)
		{
			for (const FWolfMapPolygon& P : Map->GetPolygons())
			{
				const bool bBuilding = P.Layer == EWolfMapLayer::Building;
				if (bBuilding != (Pass == 1) || !P.Bounds.Intersect(ViewBox))
				{
					continue;
				}
				// Skip polygons smaller than a pixel.
				if (P.Bounds.GetSize().GetMax() < View.CmPerPixel)
				{
					continue;
				}
				const FLinearColor Col = WolfHUDStyle::ForLayer(P.Layer);
				for (int32 I = 0; I + 2 < P.Triangles.Num(); I += 3)
				{
					FCanvasUVTri& T = Tris.AddDefaulted_GetRef();
					T.V0_Pos = View.ToScreen(P.Ring[P.Triangles[I]]);
					T.V1_Pos = View.ToScreen(P.Ring[P.Triangles[I + 1]]);
					T.V2_Pos = View.ToScreen(P.Ring[P.Triangles[I + 2]]);
					T.V0_Color = T.V1_Color = T.V2_Color = Col;
				}
			}
		}
		if (Tris.Num() > 0)
		{
			FCanvasTriangleItem Item(Tris, GWhiteTexture);
			Item.BlendMode = SE_BLEND_Opaque;
			C->DrawItem(Item);
		}

		for (const FWolfMapLine& L : Map->GetLines())
		{
			if (!L.Bounds.Intersect(ViewBox))
			{
				continue;
			}
			const FLinearColor Col = WolfHUDStyle::ForLayer(L.Layer);
			const float MinPx = L.Layer == EWolfMapLayer::Road ? 1.5f : 1.f;
			const float Thickness = FMath::Max(MinPx, L.WidthM * 100.f / View.CmPerPixel);
			FVector2D Prev = View.ToScreen(L.Points[0]);
			for (int32 I = 1; I < L.Points.Num(); ++I)
			{
				const FVector2D Next = View.ToScreen(L.Points[I]);
				C->K2_DrawLine(Prev, Next, Thickness, Col);
				Prev = Next;
			}
		}
	}

	// Landmarks.
	if (const UWolfPOISubsystem* POIs = POIData())
	{
		const UFont* Font = GEngine->GetSmallFont();
		for (int32 I = 0; I < POIs->GetPOIs().Num(); ++I)
		{
			const FWolfPOI& P = POIs->GetPOIs()[I];
			const FVector A = POIs->GetAnchorLocation(P);
			const FVector2D S = View.ToScreen(FVector2D(A.X, A.Y));
			if (FMath::Abs(S.X - View.ScreenCenter.X) > View.HalfSize.X || FMath::Abs(S.Y - View.ScreenCenter.Y) > View.HalfSize.Y)
			{
				continue;
			}
			const bool bSelected = bMapOpen && View.bLabels && I == MapSelection;
			const float R = bSelected ? 7.f : 4.f;
			FCanvasTileItem Dot(S - FVector2D(R), FVector2D(2 * R), bSelected ? FLinearColor::White : WolfHUDStyle::ForPriority(P.Data.Priority));
			C->DrawItem(Dot);
			if (View.bLabels && (P.Data.Priority <= 2 || View.CmPerPixel < 250.f || bSelected))
			{
				C->SetDrawColor(bSelected ? FColor::White : FColor(230, 230, 230));
				C->DrawText(Font, P.Data.DisplayName, S.X + R + 3.f, S.Y - 7.f);
			}
		}
	}
}

void AWolfHUD::DrawPlayerArrow(UCanvas* C, const FVector2D& At, float ScreenAngleDeg, float Size, const FLinearColor& Color)
{
	const double A = FMath::DegreesToRadians(ScreenAngleDeg);
	const FVector2D Fwd(FMath::Cos(A), FMath::Sin(A));
	const FVector2D Right(-Fwd.Y, Fwd.X);
	FCanvasUVTri T;
	T.V0_Pos = At + Fwd * Size;
	T.V1_Pos = At - Fwd * Size * 0.6f + Right * Size * 0.65f;
	T.V2_Pos = At - Fwd * Size * 0.6f - Right * Size * 0.65f;
	T.V0_Color = T.V1_Color = T.V2_Color = Color;
	TArray<FCanvasUVTri> Tris = { T };
	FCanvasTriangleItem Item(Tris, GWhiteTexture);
	C->DrawItem(Item);
}

void AWolfHUD::RenderMinimapTarget(UCanvas* InCanvas, int32 Width, int32 Height)
{
	const FVector L = GetViewLocation();
	const float CamYaw = GetViewYaw();
	FMapView View;
	View.CenterWorld = FVector2D(L.X, L.Y);
	View.RotationDeg = -90.f - CamYaw; // camera forward points up
	View.ScreenCenter = FVector2D(Width * 0.5f, Height * 0.5f);
	View.HalfSize = View.ScreenCenter;
	View.CmPerPixel = MinimapRadiusM * 100.f * MinimapZoom / (Width * 0.5f);
	DrawMapContents(InCanvas, View);

	// Player arrow shows the character's facing relative to the camera.
	float PawnYaw = CamYaw;
	if (PlayerOwner && PlayerOwner->GetPawn())
	{
		PawnYaw = PlayerOwner->GetPawn()->GetActorRotation().Yaw;
	}
	DrawPlayerArrow(InCanvas, View.ScreenCenter, PawnYaw + View.RotationDeg, 14.f, FLinearColor::White);

	// North marker on the rim.
	const double R = FMath::DegreesToRadians(View.RotationDeg);
	const FVector2D North(FMath::Sin(R), -FMath::Cos(R)); // world north (0, -1) after rotation
	const FVector2D NPos = View.ScreenCenter + North * (Width * 0.5f - 22.f);
	InCanvas->SetDrawColor(FColor(204, 0, 0));
	InCanvas->DrawText(GEngine->GetMediumFont(), TEXT("N"), NPos.X - 6.f, NPos.Y - 10.f);
}

// ---------------------------------------------------------------------------
// HUD frame
// ---------------------------------------------------------------------------
void AWolfHUD::DrawHUD()
{
	Super::DrawHUD();
	if (!Canvas)
	{
		return;
	}
	const float Dt = FApp::GetDeltaTime();
	SmoothedFrameMs = FMath::Lerp(SmoothedFrameMs, Dt * 1000.f, 0.05f);

	const double Now = FPlatformTime::Seconds();
	Messages.RemoveAll([Now](const FMessage& M) { return M.ExpireTime < Now; });
	if (bPlaqueVisible && Now > PlaqueExpire)
	{
		bPlaqueVisible = false;
	}

	if (bMapOpen)
	{
		DrawMapScreen();
	}
	else if (!bHUDHidden)
	{
		DrawCompass();
		if (bShowMinimap)
		{
			DrawMinimap();
		}
		DrawLocationAndClock();
		DrawPrompt();
		DrawPlaque();
	}
	if (bPhotoMode && !bHUDHidden)
	{
		DrawPhotoHints();
	}
	if (!bHUDHidden)
	{
		DrawMessages();
	}
	if (bShowPerf)
	{
		DrawPerf();
	}
	DrawAttribution();
}

void AWolfHUD::DrawPanel(float X, float Y, float W, float H, float Alpha)
{
	DrawRect(FLinearColor(0.02f, 0.02f, 0.02f, Alpha), X, Y, W, H);
}

void AWolfHUD::DrawTextShadowed(const FString& Text, const FLinearColor& Color, float X, float Y, UFont* Font, float Scale)
{
	DrawText(Text, FLinearColor(0, 0, 0, 0.8f), X + 1.5f, Y + 1.5f, Font, Scale);
	DrawText(Text, Color, X, Y, Font, Scale);
}

void AWolfHUD::DrawCompass()
{
	const float S = Canvas->ClipY / 1080.f;
	const float W = 640.f * S, H = 34.f * S;
	const float X0 = (Canvas->ClipX - W) * 0.5f, Y0 = 18.f * S;
	DrawPanel(X0, Y0, W, H, 0.45f);

	const float Heading = static_cast<float>(UWolfGeoLibrary::YawToHeading(GetViewYaw()));
	static const TCHAR* Cardinals[] = { TEXT("N"), TEXT("NE"), TEXT("E"), TEXT("SE"), TEXT("S"), TEXT("SW"), TEXT("W"), TEXT("NW") };
	UFont* Font = GEngine->GetMediumFont();
	for (int32 A = 0; A < 360; A += 15)
	{
		const float Delta = FRotator::NormalizeAxis(A - Heading);
		if (FMath::Abs(Delta) > 90.f)
		{
			continue;
		}
		const float X = X0 + W * 0.5f + Delta / 90.f * W * 0.5f;
		if (A % 45 == 0)
		{
			const FString Label = Cardinals[A / 45];
			float TW, TH;
			GetTextSize(Label, TW, TH, Font, S);
			DrawText(Label, A == 0 ? WolfHUDStyle::Wolf : WolfHUDStyle::Text, X - TW * 0.5f, Y0 + (H - TH) * 0.5f, Font, S);
		}
		else
		{
			DrawLine(X, Y0 + H * 0.65f, X, Y0 + H * 0.9f, WolfHUDStyle::Dim, 1.f);
		}
	}
	// Priority-1 landmarks as red pips.
	if (const UWolfPOISubsystem* POIs = POIData())
	{
		const FVector L = GetViewLocation();
		for (const FWolfPOI& P : POIs->GetPOIs())
		{
			if (P.Data.Priority > 1)
			{
				continue;
			}
			const FVector A = POIs->GetAnchorLocation(P);
			const FVector Enu = UWolfGeoLibrary::UnrealToEnuMetres(A - L);
			if (Enu.Size2D() < 15.0)
			{
				continue;
			}
			const float Bearing = FMath::RadiansToDegrees(FMath::Atan2(Enu.X, Enu.Y));
			const float Delta = FRotator::NormalizeAxis(Bearing - Heading);
			if (FMath::Abs(Delta) <= 90.f)
			{
				const float X = X0 + W * 0.5f + Delta / 90.f * W * 0.5f;
				DrawRect(WolfHUDStyle::Wolf, X - 3.f * S, Y0 + H + 2.f * S, 6.f * S, 6.f * S);
			}
		}
	}
	DrawLine(X0 + W * 0.5f, Y0, X0 + W * 0.5f, Y0 + H * 0.3f, WolfHUDStyle::Wolf, 2.f);
}

void AWolfHUD::DrawMinimap()
{
	if (!MinimapTarget)
	{
		return;
	}
	const double Now = FPlatformTime::Seconds();
	if (Now >= NextMinimapUpdate)
	{
		NextMinimapUpdate = Now + 1.0 / 30.0;
		MinimapTarget->UpdateResource();
	}
	const float S = Canvas->ClipY / 1080.f;
	const float Size = MinimapSizePx * S;
	const float X = 28.f * S, Y = Canvas->ClipY - Size - 70.f * S;
	DrawRect(FLinearColor(0, 0, 0, 0.7f), X - 3.f, Y - 3.f, Size + 6.f, Size + 6.f);
	DrawTexture(MinimapTarget, X, Y, Size, Size, 0.f, 0.f, 1.f, 1.f, FLinearColor::White, BLEND_Opaque);
	if (const AWolfCharacter* C = Cast<AWolfCharacter>(PlayerOwner ? PlayerOwner->GetPawn() : nullptr))
	{
		if (C->GetTuning()->bUseStamina)
		{
			DrawRect(FLinearColor(0, 0, 0, 0.6f), X, Y + Size + 4.f * S, Size, 5.f * S);
			DrawRect(FLinearColor(0.2f, 0.75f, 0.3f), X, Y + Size + 4.f * S, Size * C->GetStaminaFraction(), 5.f * S);
		}
	}
}

void AWolfHUD::DrawLocationAndClock()
{
	const float S = Canvas->ClipY / 1080.f;
	const double Now = FPlatformTime::Seconds();
	if (Now >= NextLocationUpdate)
	{
		NextLocationUpdate = Now + 0.5;
		const UWolfMapSubsystem* Map = MapData();
		CachedLocationName = Map ? Map->GetLocationName(GetViewLocation()) : TEXT("NC State");
	}
	FString Sub;
	if (const UWolfEnvironmentSubsystem* Env = GetWorld()->GetSubsystem<UWolfEnvironmentSubsystem>())
	{
		Sub = FString::Printf(TEXT("%s  ·  %s"), *Env->GetClockString(), *UWolfEnvironmentSubsystem::WeatherToString(Env->GetWeather()));
	}
	const AWolfCharacter* C = Cast<AWolfCharacter>(PlayerOwner ? PlayerOwner->GetPawn() : nullptr);
	if (C && C->IsSearchingForGround())
	{
		Sub += TEXT("  ·  loading ground...");
	}
	if (C && C->IsFlyMode())
	{
		Sub += TEXT("  ·  FLY");
	}
	const float X = 28.f * S, Y = Canvas->ClipY - 62.f * S;
	DrawTextShadowed(CachedLocationName, WolfHUDStyle::Text, X, Y, GEngine->GetLargeFont(), 0.85f * S);
	DrawTextShadowed(Sub, WolfHUDStyle::Dim, X, Y + 30.f * S, GEngine->GetMediumFont(), S);
}

void AWolfHUD::DrawPrompt()
{
	const AWolfCharacter* C = Cast<AWolfCharacter>(PlayerOwner ? PlayerOwner->GetPawn() : nullptr);
	AActor* Target = C ? C->GetFocusedInteractable() : nullptr;
	if (!Target || bPlaqueVisible)
	{
		return;
	}
	const float S = Canvas->ClipY / 1080.f;
	const FString Text = FString::Printf(TEXT("[E]  %s"), *IWolfInteractable::Execute_GetInteractionPrompt(Target).ToString());
	UFont* Font = GEngine->GetMediumFont();
	float TW, TH;
	GetTextSize(Text, TW, TH, Font, S);
	const float X = (Canvas->ClipX - TW) * 0.5f, Y = Canvas->ClipY * 0.72f;
	DrawPanel(X - 14.f * S, Y - 8.f * S, TW + 28.f * S, TH + 16.f * S);
	DrawText(Text, WolfHUDStyle::Text, X, Y, Font, S);
}

void AWolfHUD::DrawPlaque()
{
	if (!bPlaqueVisible)
	{
		return;
	}
	const float S = Canvas->ClipY / 1080.f;
	const float W = 620.f * S;
	UFont* Body = GEngine->GetMediumFont();

	// Greedy word wrap.
	TArray<FString> Lines;
	TArray<FString> Paragraphs;
	PlaqueBody.ParseIntoArray(Paragraphs, TEXT("\n"), false);
	for (const FString& Para : Paragraphs)
	{
		TArray<FString> Words;
		Para.ParseIntoArrayWS(Words);
		FString Line;
		for (const FString& Word : Words)
		{
			const FString Try = Line.IsEmpty() ? Word : Line + TEXT(" ") + Word;
			float TW, TH;
			GetTextSize(Try, TW, TH, Body, S);
			if (TW > W - 48.f * S && !Line.IsEmpty())
			{
				Lines.Add(Line);
				Line = Word;
			}
			else
			{
				Line = Try;
			}
		}
		Lines.Add(Line);
	}
	const float LineH = 24.f * S;
	const float H = (90.f + Lines.Num() * 24.f + 40.f) * S;
	const float X = (Canvas->ClipX - W) * 0.5f, Y = Canvas->ClipY * 0.5f - H * 0.5f;
	DrawPanel(X, Y, W, H, 0.82f);
	DrawRect(WolfHUDStyle::Wolf, X, Y, W, 5.f * S);
	DrawText(PlaqueTitle, WolfHUDStyle::Text, X + 24.f * S, Y + 22.f * S, GEngine->GetLargeFont(), S);
	for (int32 I = 0; I < Lines.Num(); ++I)
	{
		DrawText(Lines[I], WolfHUDStyle::Text, X + 24.f * S, Y + (80.f * S) + I * LineH, Body, S);
	}
	DrawText(TEXT("[E] Close"), WolfHUDStyle::Dim, X + 24.f * S, Y + H - 34.f * S, GEngine->GetSmallFont(), S);
}

void AWolfHUD::DrawMessages()
{
	const float S = Canvas->ClipY / 1080.f;
	UFont* Font = GEngine->GetMediumFont();
	float Y = 70.f * S;
	for (const FMessage& M : Messages)
	{
		float TW, TH;
		GetTextSize(M.Text, TW, TH, Font, S);
		const float X = Canvas->ClipX - TW - 36.f * S;
		DrawPanel(X - 12.f * S, Y - 6.f * S, TW + 24.f * S, TH + 12.f * S);
		DrawText(M.Text, WolfHUDStyle::Text, X, Y, Font, S);
		Y += TH + 18.f * S;
	}
}

void AWolfHUD::DrawMapScreen()
{
	const float S = Canvas->ClipY / 1080.f;
	const UWolfPOISubsystem* POIs = POIData();
	DrawRect(WolfHUDStyle::MapBg, 0.f, 0.f, Canvas->ClipX, Canvas->ClipY);

	// Ease the view toward the selected landmark.
	FWolfPOI Selected;
	const bool bHasSelection = GetSelectedPOI(Selected);
	if (bHasSelection && POIs)
	{
		const FVector A = POIs->GetAnchorLocation(Selected);
		MapCenter = FMath::Vector2DInterpTo(MapCenter, FVector2D(A.X, A.Y), FApp::GetDeltaTime(), 6.f);
	}

	const float ListW = 430.f * S;
	FMapView View;
	View.CenterWorld = MapCenter;
	View.RotationDeg = 0.f; // north up
	View.CmPerPixel = MapCmPerPixel;
	View.HalfSize = FVector2D((Canvas->ClipX - ListW) * 0.5f, Canvas->ClipY * 0.5f);
	View.ScreenCenter = View.HalfSize;
	View.bLabels = true;
	DrawMapContents(Canvas, View);

	// Player.
	const FVector L = GetViewLocation();
	const float PawnYaw = PlayerOwner && PlayerOwner->GetPawn() ? PlayerOwner->GetPawn()->GetActorRotation().Yaw : GetViewYaw();
	DrawPlayerArrow(Canvas, View.ToScreen(FVector2D(L.X, L.Y)), PawnYaw, 12.f * S, FLinearColor(0.2f, 0.8f, 1.f));

	// Scale bar.
	const float BarM = MapCmPerPixel > 600.f ? 1000.f : MapCmPerPixel > 200.f ? 500.f : 100.f;
	const float BarPx = BarM * 100.f / MapCmPerPixel;
	DrawRect(WolfHUDStyle::Text, 40.f * S, Canvas->ClipY - 60.f * S, BarPx, 3.f * S);
	DrawText(FString::Printf(TEXT("%.0f m"), BarM), WolfHUDStyle::Text, 40.f * S, Canvas->ClipY - 88.f * S, GEngine->GetSmallFont(), S);

	// Landmark list.
	const float LX = Canvas->ClipX - ListW;
	DrawPanel(LX, 0.f, ListW, Canvas->ClipY, 0.85f);
	DrawRect(WolfHUDStyle::Wolf, LX, 0.f, 5.f * S, Canvas->ClipY);
	DrawText(TEXT("NC STATE  ·  FAST TRAVEL"), WolfHUDStyle::Text, LX + 28.f * S, 30.f * S, GEngine->GetLargeFont(), 0.8f * S);
	if (POIs)
	{
		const TArray<FWolfPOI>& List = POIs->GetPOIs();
		const float RowH = 34.f * S;
		const int32 Visible = FMath::Max(1, FMath::FloorToInt((Canvas->ClipY - 220.f * S) / RowH));
		const int32 First = FMath::Clamp(MapSelection - Visible / 2, 0, FMath::Max(0, List.Num() - Visible));
		for (int32 I = First; I < FMath::Min(List.Num(), First + Visible); ++I)
		{
			const float Y = 90.f * S + (I - First) * RowH;
			const bool bSel = I == MapSelection;
			if (bSel)
			{
				DrawRect(FLinearColor(0.8f, 0.0f, 0.0f, 0.55f), LX + 16.f * S, Y - 4.f * S, ListW - 32.f * S, RowH - 2.f * S);
			}
			DrawRect(WolfHUDStyle::ForPriority(List[I].Data.Priority), LX + 26.f * S, Y + 8.f * S, 8.f * S, 8.f * S);
			DrawText(List[I].Data.DisplayName, bSel ? FLinearColor::White : WolfHUDStyle::Text, LX + 44.f * S, Y, GEngine->GetMediumFont(), S);
		}
		if (bHasSelection)
		{
			const float Y = Canvas->ClipY - 130.f * S;
			FString Info = Selected.Data.Area;
			if (Selected.Data.Source == TEXT("fallback"))
			{
				Info += TEXT("  (estimated position)");
			}
			DrawText(Info, WolfHUDStyle::Dim, LX + 28.f * S, Y, GEngine->GetSmallFont(), S);
		}
	}
	DrawText(TEXT("W/S select  ·  E or Space travel  ·  wheel zoom  ·  M close"), WolfHUDStyle::Dim,
		LX + 28.f * S, Canvas->ClipY - 90.f * S, GEngine->GetSmallFont(), S);
}

void AWolfHUD::DrawPhotoHints()
{
	const float S = Canvas->ClipY / 1080.f;
	const FString Text = TEXT("PHOTO MODE   WASD move · Space/C up/down · Shift fast · E +1 hour · Q weather · M hide HUD · P exit");
	UFont* Font = GEngine->GetSmallFont();
	float TW, TH;
	GetTextSize(Text, TW, TH, Font, S);
	const float X = (Canvas->ClipX - TW) * 0.5f, Y = Canvas->ClipY - 40.f * S;
	DrawPanel(X - 12.f * S, Y - 6.f * S, TW + 24.f * S, TH + 12.f * S);
	DrawText(Text, WolfHUDStyle::Text, X, Y, Font, S);
}

void AWolfHUD::DrawPerf()
{
	const float S = Canvas->ClipY / 1080.f;
	const FVector Geo = UWolfGeoLibrary::UnrealToGeodetic(GetViewLocation());
	const FString Text = FString::Printf(TEXT("%.0f fps  %.1f ms\n%s  h %.1f m"), 1000.f / FMath::Max(SmoothedFrameMs, 0.01f), SmoothedFrameMs,
		*UWolfGeoLibrary::FormatLatLon(Geo.Y, Geo.X), Geo.Z);
	TArray<FString> Lines;
	Text.ParseIntoArray(Lines, TEXT("\n"));
	float Y = 16.f * S;
	for (const FString& Line : Lines)
	{
		DrawTextShadowed(Line, FLinearColor(0.6f, 1.f, 0.6f), 16.f * S, Y, GEngine->GetSmallFont(), S);
		Y += 18.f * S;
	}
}

void AWolfHUD::DrawAttribution()
{
	const float S = Canvas->ClipY / 1080.f;
	UFont* Font = GEngine->GetSmallFont();
	float TW, TH;
	GetTextSize(AttributionText, TW, TH, Font, 0.85f * S);
	// Bottom-right; Cesium draws the Google/Cesium credits itself along the bottom of the viewport.
	DrawTextShadowed(AttributionText, FLinearColor(0.9f, 0.9f, 0.9f, 0.85f), Canvas->ClipX - TW - 12.f * S, Canvas->ClipY - TH - 8.f * S, Font, 0.85f * S);
}
