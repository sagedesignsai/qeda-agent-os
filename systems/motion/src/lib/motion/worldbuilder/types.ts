/**
 * Worldbuilder contracts live in @qeda/ipc-contracts.
 * Re-export only the Worldbuilder surface so local index barrels stay unambiguous.
 */
export type {
  GeoPoint,
  GeoBBox,
  Point2D,
  WorldDataProvider,
  WorldModelPoolEntry,
  WorldPropertyPools,
  WorldBuildOptions,
  OsmRoadKind,
  OsmBuildingKind,
  OsmRoadFeature,
  OsmBuildingFeature,
  OsmLanduseFeature,
  OsmTreeFeature,
  OsmPoiFeature,
  WorldOsmDataset,
  WorldDemGrid,
  WorldPropInstance,
  WorldSplinePath,
  WorldHotspotSpec,
  CompiledMeshData,
  CompiledRoadNetwork,
  CompiledParcelsResult,
} from '@qeda/ipc-contracts';
