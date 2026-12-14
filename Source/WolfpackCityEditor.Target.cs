using UnrealBuildTool;

public class WolfpackCityEditorTarget : TargetRules
{
	public WolfpackCityEditorTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Editor;
		DefaultBuildSettings = BuildSettingsVersion.Latest;
		IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
		ExtraModuleNames.Add("WolfpackCity");
	}
}
