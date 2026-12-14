using UnrealBuildTool;

public class WolfpackCityTarget : TargetRules
{
	public WolfpackCityTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Game;
		DefaultBuildSettings = BuildSettingsVersion.Latest;
		IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
		ExtraModuleNames.Add("WolfpackCity");
	}
}
