# Phase 0 setup checklist (you, about one evening)

Done when: the project builds from the command line and opens in the editor.

1. Install **Unreal Engine 5.8** (the newest version Cesium for Unreal supports; it can sit next to 5.9) from the Epic Games Launcher.
   Set the environment variable `UE_ROOT` to its folder, e.g. `C:\Program Files\Epic Games\UE_5.8`.
2. Install **Visual Studio 2022** with workloads "Game development with C++" and
   "Desktop development with C++" (include the Windows 10/11 SDK).
3. Install **Git** and **Git LFS**, then in this repo run `git lfs install`.
4. Install **Python 3.11+** and create the pipeline venv:
   ```powershell
   py -3.11 -m venv Tools/pipeline/.venv
   Tools/pipeline/.venv/Scripts/pip install -r Tools/pipeline/requirements.txt
   ```
5. Cesium for Unreal for 5.8 (check_setup.ps1 -Fix does this): download `CesiumForUnreal-58-*.zip` from github.com/CesiumGS/cesium-unreal/releases and unzip it so that `Plugins\CesiumForUnreal\CesiumForUnreal.uplugin` exists (or Fab > "Install to Engine" > 5.8).
6. Right-click `WolfpackCity.uproject` > **Generate Visual Studio project files**.
7. Build from a terminal in the repo root:
   ```powershell
   & "$env:UE_ROOT/Engine/Build/BatchFiles/Build.bat" WolfpackCityEditor Win64 Development -Project="$PWD/WolfpackCity.uproject" -WaitMutex
   ```
8. Open `WolfpackCity.uproject`. When asked about missing modules, choose Yes to rebuild.
9. Optional but recommended for Phase 1/2 testing: in the Content Browser click
   **Add > Add Feature or Content Pack > Third Person** to get the mannequin
   (AWolfCharacter uses it automatically until BP_WolfCharacter exists).
10. **Window > Cesium** > **Connect to Cesium ion** and sign in (free account at cesium.com/ion).
    In your ion account, add **Google Photorealistic 3D Tiles** from the Asset Depot (asset 2275207).
    Back in the Cesium panel click **Token** > **Create a new token** (or "Use an existing token") >
    **Create New Project Default Token**. Cesium stores it under Content/CesiumSettings/,
    which is git-ignored, so it never reaches the repo.
11. Install Claude Code and start it in the repo root (CLAUDE.md and PLAN.md are already here).

Accounts: Epic Games, Cesium ion (free tier; check current quotas), GitHub.
Hardware: RTX 3070 / 32 GB RAM / 8 cores minimum; RTX 4080 / 64 GB recommended; 250 GB free SSD.
