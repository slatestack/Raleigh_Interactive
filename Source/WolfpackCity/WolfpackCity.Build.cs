using UnrealBuildTool;

public class WolfpackCity : ModuleRules
{
	public WolfpackCity(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;

		// Folders mirror the plan: Core, Player, World, Environment, UI, Debug.
		PublicIncludePaths.Add(ModuleDirectory);

		PublicDependencyModuleNames.AddRange(new string[]
		{
			"Core",
			"CoreUObject",
			"Engine",
			"InputCore",
			"EnhancedInput",
			"DeveloperSettings",
		});

		PrivateDependencyModuleNames.AddRange(new string[]
		{
			"Json",
			"JsonUtilities",
			"Niagara",
			"RenderCore",
			"RHI",
			"ApplicationCore",
		});

		// Cesium is used through reflection only (class and property names), so
		// the game module builds even before the Cesium plugin is installed and
		// is insulated from Cesium C++ API changes between releases.
	}
}
