import { useLocalSearchParams } from 'expo-router';
import { ArtifactDetail } from '../../src/artifact-detail.tsx';
import { artifactParam } from '../../src/detail.ts';

export default function ArtifactRoute() {
  return <ArtifactDetail artifactId={artifactParam(useLocalSearchParams<{ id: string }>().id)} />;
}
