// Console commands for every Wolfpack City system (CLAUDE.md rule 7).
// Type 'wolfhelp' in the console for the list.

#include "Core/WolfGameInstance.h"
#include "Environment/WolfEnvironmentSubsystem.h"
#include "Player/WolfCharacter.h"
#include "Player/WolfPlayerController.h"
#include "UI/WolfHUD.h"
#include "World/WolfGeoLibrary.h"
#include "World/WolfMapSubsystem.h"
#include "World/WolfPOIMarker.h"
#include "World/WolfPOISubsystem.h"
#include "World/WolfRoadSpline.h"
#include "WolfpackCity.h"
#include "Containers/Ticker.h"
#include "Engine/GameInstance.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformApplicationMisc.h"
#include "Misc/App.h"
#include "RHI.h"
#include "RenderCore.h"
#include "UObject/UnrealType.h"

namespace WolfConsole
{
	AWolfPlayerController* PC(UWorld* World)
	{
		return World ? Cast<AWolfPlayerController>(World->GetFirstPlayerController()) : nullptr;
	}

	AWolfCharacter* Character(UWorld* World)
	{
		AWolfPlayerController* P = PC(World);
		return P ? P->GetWolfCharacter() : nullptr;
	}

	void Reply(UWorld* World, const FString& Message, bool bToast = true)
	{
		UE_LOG(LogWolf, Display, TEXT("%s"), *Message);
		AWolfPlayerController* P = PC(World);
		if (AWolfHUD* HUD = P ? P->GetWolfHUD() : nullptr; HUD && bToast)
		{
			FString First, Rest;
			HUD->ShowMessage(Message.Split(TEXT("\n"), &First, &Rest) ? First : Message, 4.f);
		}
	}

	bool ParseBool(const TArray<FString>& Args, bool bCurrent)
	{
		if (Args.Num() == 0)
		{
			return !bCurrent; // toggle
		}
		const FString& A = Args[0];
		return A == TEXT("1") || A.Equals(TEXT("on"), ESearchCase::IgnoreCase) || A.Equals(TEXT("true"), ESearchCase::IgnoreCase);
	}

	// --- Cesium via reflection -------------------------------------------------
	bool CallFloatGetter(UObject* Obj, FName FuncName, double& Out)
	{
		UFunction* F = Obj->FindFunction(FuncName);
		if (!F || F->NumParms != 1)
		{
			return false;
		}
		TArray<uint8> Buffer;
		Buffer.SetNumZeroed(FMath::Max<int32>(F->ParmsSize, 16));
		Obj->ProcessEvent(F, Buffer.GetData());
		FProperty* Ret = F->GetReturnProperty();
		if (const FFloatProperty* FP = CastField<FFloatProperty>(Ret)) { Out = FP->GetPropertyValue_InContainer(Buffer.GetData()); return true; }
		if (const FDoubleProperty* DP = CastField<FDoubleProperty>(Ret)) { Out = DP->GetPropertyValue_InContainer(Buffer.GetData()); return true; }
		return false;
	}

	bool SetNumberProperty(UObject* Obj, FName Name, double Value)
	{
		FProperty* P = Obj->GetClass()->FindPropertyByName(Name);
		if (FDoubleProperty* D = CastField<FDoubleProperty>(P)) { D->SetPropertyValue_InContainer(Obj, Value); return true; }
		if (FFloatProperty* F = CastField<FFloatProperty>(P)) { F->SetPropertyValue_InContainer(Obj, static_cast<float>(Value)); return true; }
		if (FIntProperty* I = CastField<FIntProperty>(P)) { I->SetPropertyValue_InContainer(Obj, FMath::RoundToInt(Value)); return true; }
		return false;
	}

	FString CesiumSummary(UWorld* World)
	{
		FString Out;
		for (TActorIterator<AActor> It(World); It; ++It)
		{
			AActor* A = *It;
			if (!A->GetClass()->GetName().Contains(TEXT("Cesium3DTileset")))
			{
				continue;
			}
			double Progress = -1.0;
			CallFloatGetter(A, TEXT("GetLoadProgress"), Progress);
			int32 Tiles = 0;
			TInlineComponentArray<UActorComponent*> Components(A);
			for (const UActorComponent* C : Components)
			{
				if (C->GetClass()->GetName().Contains(TEXT("Gltf")))
				{
					++Tiles;
				}
			}
			Out += FString::Printf(TEXT("  tileset %s: %d tiles loaded, load progress %.0f%%\n"), *A->GetName(), Tiles, Progress);
		}
		return Out.IsEmpty() ? TEXT("  no Cesium3DTileset in the level\n") : Out;
	}

	// --- perf sampling ------------------------------------------------------------
	struct FPerfSample { float Frame, Game, Draw, GPU, RHI; };

	struct FPerfRun
	{
		TWeakObjectPtr<UWorld> World;
		double EndTime = 0.0;
		TArray<FPerfSample> Samples;
		FTSTicker::FDelegateHandle Handle;
	};
	TSharedPtr<FPerfRun> ActivePerf;

	FPerfSample SampleNow()
	{
		FPerfSample S;
		S.Frame = static_cast<float>(FApp::GetDeltaTime() * 1000.0);
		S.Game = FPlatformTime::ToMilliseconds(GGameThreadTime);
		S.Draw = FPlatformTime::ToMilliseconds(GRenderThreadTime);
		S.GPU = FPlatformTime::ToMilliseconds(RHIGetGPUFrameCycles(0));
		S.RHI = FPlatformTime::ToMilliseconds(GRHIThreadTime);
		return S;
	}

	FString FormatPerf(UWorld* World, const TArray<FPerfSample>& Samples, double Seconds)
	{
		auto Stat = [&Samples](float FPerfSample::* Field, float& Avg, float& P95, float& Max)
		{
			TArray<float> V;
			for (const FPerfSample& S : Samples) { V.Add(S.*Field); }
			V.Sort();
			float Sum = 0.f;
			for (float X : V) { Sum += X; }
			Avg = V.Num() ? Sum / V.Num() : 0.f;
			P95 = V.Num() ? V[FMath::Min(V.Num() - 1, FMath::FloorToInt(V.Num() * 0.95f))] : 0.f;
			Max = V.Num() ? V.Last() : 0.f;
		};
		FString Out = FString::Printf(TEXT("perf: %d frames over %.1f s (avg / p95 / max ms)\n"), Samples.Num(), Seconds);
		const TPair<const TCHAR*, float FPerfSample::*> Rows[] = {
			{ TEXT("frame"), &FPerfSample::Frame }, { TEXT("game "), &FPerfSample::Game }, { TEXT("draw "), &FPerfSample::Draw },
			{ TEXT("gpu  "), &FPerfSample::GPU }, { TEXT("rhi  "), &FPerfSample::RHI } };
		for (const auto& Row : Rows)
		{
			float Avg, P95, Max;
			Stat(Row.Value, Avg, P95, Max);
			Out += FString::Printf(TEXT("  %s %6.2f / %6.2f / %6.2f\n"), Row.Key, Avg, P95, Max);
		}
		float AvgFrame, P95Frame, MaxFrame;
		Stat(&FPerfSample::Frame, AvgFrame, P95Frame, MaxFrame);
		Out += FString::Printf(TEXT("  fps %.1f (budget: 16.6 ms recommended PC, 33.3 ms minimum PC)\n"), AvgFrame > 0 ? 1000.f / AvgFrame : 0.f);
		const FPlatformMemoryStats Mem = FPlatformMemory::GetStats();
		Out += FString::Printf(TEXT("  cpu memory used %.2f GB (GPU memory: run 'stat rhi')\n"), Mem.UsedPhysical / (1024.0 * 1024.0 * 1024.0));
		Out += CesiumSummary(World);
		if (const AWolfCharacter* C = Character(World))
		{
			const FVector Geo = UWolfGeoLibrary::UnrealToGeodetic(C->GetActorLocation());
			Out += FString::Printf(TEXT("  at %s\n"), *UWolfGeoLibrary::FormatLatLon(Geo.Y, Geo.X));
		}
		return Out;
	}

	void Perf(const TArray<FString>& Args, UWorld* World)
	{
		const float Seconds = Args.Num() > 0 ? FCString::Atof(*Args[0]) : 5.f;
		if (Seconds <= 0.f)
		{
			const FString Out = FormatPerf(World, { SampleNow() }, 0.0);
			FPlatformApplicationMisc::ClipboardCopy(*Out);
			Reply(World, Out + TEXT("(copied to clipboard)"));
			return;
		}
		if (ActivePerf.IsValid())
		{
			FTSTicker::GetCoreTicker().RemoveTicker(ActivePerf->Handle);
		}
		ActivePerf = MakeShared<FPerfRun>();
		ActivePerf->World = World;
		ActivePerf->EndTime = FPlatformTime::Seconds() + Seconds;
		Reply(World, FString::Printf(TEXT("perf: sampling for %.0f s... keep playing normally"), Seconds));
		ActivePerf->Handle = FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda([Seconds](float)
		{
			TSharedPtr<FPerfRun> Run = ActivePerf;
			if (!Run.IsValid() || !Run->World.IsValid())
			{
				ActivePerf.Reset();
				return false;
			}
			Run->Samples.Add(SampleNow());
			if (FPlatformTime::Seconds() < Run->EndTime)
			{
				return true;
			}
			const FString Out = FormatPerf(Run->World.Get(), Run->Samples, Seconds);
			FPlatformApplicationMisc::ClipboardCopy(*Out);
			Reply(Run->World.Get(), Out + TEXT("(copied to clipboard: paste it into the chat)"));
			ActivePerf.Reset();
			return false;
		}));
	}

	// --- other commands -------------------------------------------------------------
	void Teleport(const TArray<FString>& Args, UWorld* World)
	{
		AWolfPlayerController* P = PC(World);
		Reply(World, P ? P->TeleportCommand(Args) : TEXT("tp: no player"));
	}

	void ListPOIs(const TArray<FString>& Args, UWorld* World)
	{
		const UWolfPOISubsystem* POIs = World && World->GetGameInstance() ? World->GetGameInstance()->GetSubsystem<UWolfPOISubsystem>() : nullptr;
		if (!POIs)
		{
			return;
		}
		const AWolfCharacter* C = Character(World);
		FString Out = FString::Printf(TEXT("%d POIs from %s\n"), POIs->GetPOIs().Num(), *POIs->GetSourceDescription());
		for (const FWolfPOI& P : POIs->GetPOIs())
		{
			const double Dist = C ? FVector::Dist2D(C->GetActorLocation(), POIs->GetAnchorLocation(P)) / 100.0 : 0.0;
			Out += FString::Printf(TEXT("  [%d] %-24s %-36s %6.0f m  %s%s\n"), P.Data.Priority, *P.Id.ToString(), *P.Data.DisplayName, Dist,
				*P.Data.Source, P.Data.bHasElevation ? TEXT("") : TEXT(" (no elevation)"));
		}
		Reply(World, Out, false);
	}

	void ShowPOIs(const TArray<FString>& Args, UWorld* World)
	{
		const bool bOn = ParseBool(Args, AWolfPOIMarker::AreDebugMarkersVisible());
		AWolfPOIMarker::SetAllDebugVisible(World, bOn);
		Reply(World, bOn ? TEXT("POI beams on: each beam marks the OSM landmark position") : TEXT("POI beams off"));
	}

	void ShowRoads(const TArray<FString>& Args, UWorld* World)
	{
		static bool bShown = false;
		bShown = ParseBool(Args, bShown);
		AWolfRoadSpline::DrawAll(World, bShown);
		int32 Count = 0;
		for (TActorIterator<AWolfRoadSpline> It(World); It; ++It) { ++Count; }
		Reply(World, FString::Printf(TEXT("OSM splines %s (%d in level; red road, yellow path, grey rail)"), bShown ? TEXT("shown") : TEXT("hidden"), Count));
	}

	void SetTime(const TArray<FString>& Args, UWorld* World)
	{
		UWolfEnvironmentSubsystem* Env = World ? World->GetSubsystem<UWolfEnvironmentSubsystem>() : nullptr;
		if (!Env)
		{
			return;
		}
		if (Args.Num() == 0)
		{
			Reply(World, FString::Printf(TEXT("time %s (%.2f h), sun elevation %.1f deg, azimuth %.0f deg, scale %.0fx. Usage: settime 18.5 | settime 18:30"),
				*Env->GetClockString(), Env->GetTimeOfDay(), Env->GetSunElevation(), Env->GetSunAzimuth(), Env->GetTimeScale()));
			return;
		}
		FString H, M;
		float Hours = Args[0].Split(TEXT(":"), &H, &M) ? FCString::Atof(*H) + FCString::Atof(*M) / 60.f : FCString::Atof(*Args[0]);
		Env->SetTimeOfDay(Hours);
		Reply(World, FString::Printf(TEXT("time %s, sun elevation %.1f deg"), *Env->GetClockString(), Env->GetSunElevation()));
	}

	void TimeScale(const TArray<FString>& Args, UWorld* World)
	{
		if (UWolfEnvironmentSubsystem* Env = World ? World->GetSubsystem<UWolfEnvironmentSubsystem>() : nullptr)
		{
			if (Args.Num() > 0)
			{
				Env->SetTimeScale(FCString::Atof(*Args[0]));
			}
			Reply(World, FString::Printf(TEXT("timescale %.1fx (a game day takes %.1f real minutes)"), Env->GetTimeScale(),
				Env->GetTimeScale() > 0 ? 1440.f / Env->GetTimeScale() : 0.f));
		}
	}

	void Weather(const TArray<FString>& Args, UWorld* World)
	{
		UWolfEnvironmentSubsystem* Env = World ? World->GetSubsystem<UWolfEnvironmentSubsystem>() : nullptr;
		EWolfWeather W;
		if (!Env || Args.Num() == 0 || !UWolfEnvironmentSubsystem::WeatherFromString(Args[0], W))
		{
			Reply(World, TEXT("usage: weather clear|overcast|rain|fog [blend seconds]"));
			return;
		}
		Env->SetWeather(W, Args.Num() > 1 ? FCString::Atof(*Args[1]) : 10.f);
		Reply(World, FString::Printf(TEXT("weather -> %s"), *UWolfEnvironmentSubsystem::WeatherToString(W)));
	}

	void PhotoMode(const TArray<FString>& Args, UWorld* World)
	{
		if (AWolfPlayerController* P = PC(World))
		{
			P->SetPhotoMode(P->GetControlMode() != EWolfControlMode::Photo);
		}
	}

	void FallGuard(const TArray<FString>& Args, UWorld* World)
	{
		if (AWolfCharacter* C = Character(World))
		{
			C->SetFallGuardEnabled(ParseBool(Args, C->IsFallGuardEnabled()));
			Reply(World, FString::Printf(TEXT("fall guard %s; last safe spot %s"), C->IsFallGuardEnabled() ? TEXT("on") : TEXT("off"), *C->GetLastSafeLocation().ToString()));
		}
	}

	void WhereAmI(const TArray<FString>& Args, UWorld* World)
	{
		AWolfCharacter* C = Character(World);
		AWolfPlayerController* P = PC(World);
		if (!C || !P)
		{
			return;
		}
		const FVector L = C->GetActorLocation() - FVector(0, 0, 90);
		const FVector Geo = UWolfGeoLibrary::UnrealToGeodetic(L);
		const FVector Enu = UWolfGeoLibrary::UnrealToEnuMetres(L);
		FString Name;
		if (const UWolfMapSubsystem* Map = World->GetGameInstance()->GetSubsystem<UWolfMapSubsystem>())
		{
			Name = Map->GetLocationName(L);
		}
		const FString Out = FString::Printf(TEXT("%s | %s | h %.2f m (ellipsoid) | ENU %.1f E %.1f N %.1f U | heading %.0f deg | Unreal %s"),
			*Name, *UWolfGeoLibrary::FormatLatLon(Geo.Y, Geo.X), Geo.Z, Enu.X, Enu.Y, Enu.Z,
			UWolfGeoLibrary::YawToHeading(P->GetControlRotation().Yaw), *L.ToString());
		FPlatformApplicationMisc::ClipboardCopy(*Out);
		Reply(World, Out);
	}

	void SavePos(const TArray<FString>& Args, UWorld* World)
	{
		UWolfGameInstance* GI = World ? Cast<UWolfGameInstance>(World->GetGameInstance()) : nullptr;
		Reply(World, GI && GI->SaveProgress() ? TEXT("saved position, time and weather") : TEXT("save failed"));
	}

	void LoadPos(const TArray<FString>& Args, UWorld* World)
	{
		UWolfGameInstance* GI = World ? Cast<UWolfGameInstance>(World->GetGameInstance()) : nullptr;
		Reply(World, GI && GI->RestoreProgress(true, true) ? TEXT("restored the saved position") : TEXT("no save found"));
	}

	void ReloadData(const TArray<FString>& Args, UWorld* World)
	{
		UGameInstance* GI = World ? World->GetGameInstance() : nullptr;
		if (!GI)
		{
			return;
		}
		const int32 N = GI->GetSubsystem<UWolfPOISubsystem>()->Reload();
		const bool bMap = GI->GetSubsystem<UWolfMapSubsystem>()->Reload();
		Reply(World, FString::Printf(TEXT("reloaded %d POIs; minimap %s"), N, bMap ? TEXT("loaded") : TEXT("missing")));
	}

	void TileQuality(const TArray<FString>& Args, UWorld* World)
	{
		// tilequality <max screen-space error> [max simultaneous tile loads]
		if (Args.Num() == 0)
		{
			Reply(World, TEXT("usage: tilequality <sse, default 16; higher = faster/blurrier> [tile loads: 40 recommended, 20 minimum PC]"));
			return;
		}
		int32 Count = 0;
		for (TActorIterator<AActor> It(World); It; ++It)
		{
			AActor* A = *It;
			if (!A->GetClass()->GetName().Contains(TEXT("Cesium3DTileset")))
			{
				continue;
			}
			SetNumberProperty(A, TEXT("MaximumScreenSpaceError"), FCString::Atof(*Args[0]));
			if (Args.Num() > 1)
			{
				SetNumberProperty(A, TEXT("MaximumSimultaneousTileLoads"), FCString::Atoi(*Args[1]));
			}
			if (UFunction* Refresh = A->FindFunction(TEXT("RefreshTileset")); Refresh && Refresh->NumParms == 0)
			{
				A->ProcessEvent(Refresh, nullptr);
			}
			++Count;
		}
		Reply(World, FString::Printf(TEXT("tilequality applied to %d tileset(s)"), Count));
	}

	void PerfHUD(const TArray<FString>& Args, UWorld* World)
	{
		AWolfPlayerController* P = PC(World);
		if (AWolfHUD* HUD = P ? P->GetWolfHUD() : nullptr)
		{
			HUD->SetPerfOverlay(ParseBool(Args, HUD->IsPerfOverlayVisible()));
		}
	}

	void Sensitivity(const TArray<FString>& Args, UWorld* World)
	{
		if (AWolfPlayerController* P = PC(World))
		{
			if (Args.Num() > 0)
			{
				P->LookSensitivityScale = FMath::Max(0.05f, FCString::Atof(*Args[0]));
			}
			Reply(World, FString::Printf(TEXT("look sensitivity x%.2f"), P->LookSensitivityScale));
		}
	}

	void Help(const TArray<FString>& Args, UWorld* World)
	{
		Reply(World, TEXT(
			"Wolfpack City commands:\n"
			"  tp <poi | lat lon | home>    teleport (snaps to streamed ground)\n"
			"  fly / walk                   no-clip flight / land\n"
			"  perf [seconds]               frame, game, draw, GPU ms + Cesium tiles (copied to clipboard)\n"
			"  perfhud [0|1]                fps / position overlay\n"
			"  pois                         list landmarks and where they came from\n"
			"  showpois [0|1]               beams at landmark positions (alignment check)\n"
			"  showroads [0|1]              draw imported OSM splines\n"
			"  whereami                     lat/lon/height + ENU (copied to clipboard)\n"
			"  settime <h | hh:mm>          time of day; timescale <x>\n"
			"  weather <clear|overcast|rain|fog> [blend]\n"
			"  photomode                    free camera (also P)\n"
			"  fallguard [0|1]              fall-through guard\n"
			"  savepos / loadpos            save or restore position, time, weather\n"
			"  reloaddata                   reload pois.json / minimap.json\n"
			"  tilequality <sse> [loads]    Google tiles detail and requests in flight\n"
			"  wolfsens <scale>             look sensitivity"), false);
	}
}

#define WOLF_CMD(Name, Help, Func) \
	static FAutoConsoleCommandWithWorldAndArgs GWolfCmd_##Func(TEXT(Name), TEXT(Help), FConsoleCommandWithWorldAndArgsDelegate::CreateStatic(&WolfConsole::Func))

WOLF_CMD("tp", "tp <poi id|alias|name> | tp <lat> <lon> | tp home", Teleport);
WOLF_CMD("perf", "perf [seconds]: frame/game/draw/GPU times and Cesium tiles, copied to clipboard", Perf);
WOLF_CMD("perfhud", "perfhud [0|1]: on-screen fps and position", PerfHUD);
WOLF_CMD("pois", "List landmarks", ListPOIs);
WOLF_CMD("showpois", "showpois [0|1]: landmark beams for alignment checks", ShowPOIs);
WOLF_CMD("showroads", "showroads [0|1]: draw imported OSM road splines", ShowRoads);
WOLF_CMD("whereami", "Print and copy the player's geographic position", WhereAmI);
WOLF_CMD("settime", "settime <hours|hh:mm>: Raleigh local time of day", SetTime);
WOLF_CMD("timescale", "timescale <x>: game clock speed (1 = real time)", TimeScale);
WOLF_CMD("weather", "weather clear|overcast|rain|fog [blend seconds]", Weather);
WOLF_CMD("photomode", "Toggle photo mode", PhotoMode);
WOLF_CMD("fallguard", "fallguard [0|1]: teleport back after falling through the world", FallGuard);
WOLF_CMD("savepos", "Save position, time and weather", SavePos);
WOLF_CMD("loadpos", "Restore the saved position, time and weather", LoadPos);
WOLF_CMD("reloaddata", "Reload pois.json / DT_POIs and minimap.json", ReloadData);
WOLF_CMD("tilequality", "tilequality <max screen-space error> [max simultaneous tile loads]", TileQuality);
WOLF_CMD("wolfsens", "wolfsens <scale>: look sensitivity multiplier", Sensitivity);
WOLF_CMD("wolfhelp", "List Wolfpack City console commands", Help);

#undef WOLF_CMD
