#include "Core/WolfProjectSettings.h"
#include "Misc/Paths.h"
#include "HAL/FileManager.h"

UWolfProjectSettings::UWolfProjectSettings()
{
	PlayerCharacterClass = FSoftClassPath(TEXT("/Game/WolfpackCity/Characters/BP_WolfCharacter.BP_WolfCharacter_C"));
	POIDataTable = FSoftObjectPath(TEXT("/Game/WolfpackCity/Data/DT_POIs.DT_POIs"));
	WeatherParameterCollection = FSoftObjectPath(TEXT("/Game/WolfpackCity/Environment/MPC_Weather.MPC_Weather"));
	RainSystem = FSoftObjectPath(TEXT("/Game/WolfpackCity/Environment/NS_Rain.NS_Rain"));
	BelltowerChime = FSoftObjectPath(TEXT("/Game/WolfpackCity/Audio/S_BelltowerChime.S_BelltowerChime"));
	// Editor/dev: the pipeline output. Packaged: the staged copy (stage_for_packaging.py).
	DataDirectories = { TEXT("data/processed"), TEXT("Content/WolfpackCity/Data") };
}

FString UWolfProjectSettings::FindDataFile(const FString& FileName) const
{
	for (const FString& Dir : DataDirectories)
	{
		const FString Candidate = FPaths::ConvertRelativePathToFull(FPaths::Combine(FPaths::ProjectDir(), Dir, FileName));
		if (IFileManager::Get().FileExists(*Candidate))
		{
			return Candidate;
		}
	}
	return FString();
}
