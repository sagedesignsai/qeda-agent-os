import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { Button } from '@/components/ui/button';
import type { MotionAsset } from '@/lib/motion/types';
import type {
  WorldDataProvider,
  WorldPropertyPools,
} from '@/lib/motion/worldbuilder/types';

interface MotionWorldbuilderConfigPanelProps {
  mode: 'editor' | 'create';
  projectName: string;
  provider: WorldDataProvider;
  mapboxToken: string;
  localGeoJsonPath: string;
  localDemJsonPath: string;
  
  residentialAssetId: string;
  apartmentAssetId: string;
  commercialAssetId: string;
  foliageAssetId: string;
  vehicleAssetId: string;
  
  flattenHeroParcel: boolean;
  synthesizeSparseLots: boolean;
  foliageDensity: number;
  trafficDensity: number;
  timeOfDay: number;
  
  projectAssets: readonly MotionAsset[];
  
  onProjectNameChange: (name: string) => void;
  onProviderChange: (provider: WorldDataProvider) => void;
  onMapboxTokenChange: (token: string) => void;
  onResidentialChange: (id: string) => void;
  onApartmentChange: (id: string) => void;
  onCommercialChange: (id: string) => void;
  onFoliageChange: (id: string) => void;
  onVehicleChange: (id: string) => void;
  onFlattenHeroParcelChange: (val: boolean) => void;
  onSynthesizeSparseLots: (val: boolean) => void;
  onFoliageDensityChange: (val: number) => void;
  onTrafficDensityChange: (val: number) => void;
  onTimeOfDayChange: (val: number) => void;
  onPickFile: (kind: 'geo' | 'dem') => void;
}

const poolSelect = (
  label: string,
  value: string,
  onChange: (val: string) => void,
  assets: readonly MotionAsset[],
) => {
  const modelAssets = assets.filter((a) => a.kind === 'model');
  
  return (
    <label className="flex items-center justify-between gap-2 text-[11px]">
      <span className="text-muted-foreground">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-7 max-w-44 rounded border border-border/60 bg-background px-2 text-[11px]"
      >
        <option value="">None (Procedural Fallback)</option>
        {modelAssets.length === 0 ? (
          <option disabled>No models imported</option>
        ) : (
          modelAssets.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))
        )}
      </select>
    </label>
  );
};

export function MotionWorldbuilderConfigPanel({
  mode,
  projectName,
  provider,
  mapboxToken,
  localGeoJsonPath,
  localDemJsonPath,
  residentialAssetId,
  apartmentAssetId,
  commercialAssetId,
  foliageAssetId,
  vehicleAssetId,
  flattenHeroParcel,
  synthesizeSparseLots,
  foliageDensity,
  trafficDensity,
  timeOfDay,
  projectAssets,
  onProjectNameChange,
  onProviderChange,
  onMapboxTokenChange,
  onResidentialChange,
  onApartmentChange,
  onCommercialChange,
  onFoliageChange,
  onVehicleChange,
  onFlattenHeroParcelChange,
  onSynthesizeSparseLots,
  onFoliageDensityChange,
  onTrafficDensityChange,
  onTimeOfDayChange,
  onPickFile,
}: MotionWorldbuilderConfigPanelProps) {
  return (
    <div className="flex flex-col gap-3 text-xs">
      {mode === 'create' && (
        <label className="block space-y-1">
          <span className="text-[11px] font-medium">Project name</span>
          <Input
            value={projectName}
            onChange={(e) => onProjectNameChange(e.target.value)}
            className="h-8 text-xs"
          />
        </label>
      )}

      <div className="space-y-1.5 rounded-lg border border-border/60 p-2.5">
        <span className="block text-[11px] font-medium">Data Source</span>
        <select
          value={provider}
          onChange={(e) => onProviderChange(e.target.value as WorldDataProvider)}
          className="h-7 w-full rounded border border-border/60 bg-background px-2 text-[11px]"
        >
          <option value="osm-terrarium">Free OSM (Overpass) + Terrarium DEM</option>
          <option value="mapbox">OSM + Mapbox Terrain-RGB (API Key)</option>
          <option value="local-file">Local GeoJSON / OSM + DEM File</option>
        </select>
        {provider === 'mapbox' && (
          <Input
            type="password"
            value={mapboxToken}
            onChange={(e) => onMapboxTokenChange(e.target.value)}
            placeholder="Mapbox access token..."
            className="h-7 text-[11px]"
          />
        )}
        {provider === 'local-file' && (
          <div className="space-y-1">
            <div className="flex gap-1">
              <Input value={localGeoJsonPath} readOnly placeholder="GeoJSON / OSM path" className="h-7 text-[10px]" />
              <Button type="button" size="sm" variant="outline" className="h-7 text-[10px]" onClick={() => onPickFile('geo')}>
                Browse
              </Button>
            </div>
            <div className="flex gap-1">
              <Input value={localDemJsonPath} readOnly placeholder="Optional DEM JSON" className="h-7 text-[10px]" />
              <Button type="button" size="sm" variant="outline" className="h-7 text-[10px]" onClick={() => onPickFile('dem')}>
                Browse
              </Button>
            </div>
          </div>
        )}
      </div>

      <div className="space-y-1.5 rounded-lg border border-border/60 p-2.5">
        <span className="block text-[11px] font-medium">Model Pools (Optional)</span>
        <p className="text-[10px] text-muted-foreground mb-2">Select imported models for each category, or leave empty for procedural fallback.</p>
        {poolSelect('Houses', residentialAssetId, onResidentialChange, projectAssets)}
        {poolSelect('Apartments', apartmentAssetId, onApartmentChange, projectAssets)}
        {poolSelect('Commercial', commercialAssetId, onCommercialChange, projectAssets)}
        {poolSelect('Trees / Foliage', foliageAssetId, onFoliageChange, projectAssets)}
        {poolSelect('Vehicles', vehicleAssetId, onVehicleChange, projectAssets)}
      </div>

      <div className="space-y-2 rounded-lg border border-border/60 p-2.5">
        <span className="block text-[11px] font-medium">Grading, Density & Sky</span>
        <label className="flex items-center gap-2 text-[11px]">
          <input
            type="checkbox"
            checked={flattenHeroParcel}
            onChange={(e) => onFlattenHeroParcelChange(e.target.checked)}
          />
          Flatten Hero Parcel pad for Model Builder
        </label>
        <label className="flex items-center gap-2 text-[11px]">
          <input
            type="checkbox"
            checked={synthesizeSparseLots}
            onChange={(e) => onSynthesizeSparseLots(e.target.checked)}
          />
          Auto-populate sparse residential streets
        </label>
        <div className="space-y-1">
          <div className="flex justify-between text-[10px] text-muted-foreground">
            <span>Foliage density</span>
            <span>{Math.round(foliageDensity * 100)}%</span>
          </div>
          <Slider
            min={0}
            max={1}
            step={0.05}
            value={[foliageDensity]}
            onValueChange={([v]) => onFoliageDensityChange(v ?? 0.55)}
          />
        </div>
        <div className="space-y-1">
          <div className="flex justify-between text-[10px] text-muted-foreground">
            <span>Traffic & crowd density</span>
            <span>{Math.round(trafficDensity * 100)}%</span>
          </div>
          <Slider
            min={0}
            max={1}
            step={0.05}
            value={[trafficDensity]}
            onValueChange={([v]) => onTrafficDensityChange(v ?? 0.6)}
          />
        </div>
        <div className="space-y-1">
          <div className="flex justify-between text-[10px] text-muted-foreground">
            <span>Time of day</span>
            <span>{timeOfDay.toFixed(1)}h</span>
          </div>
          <Slider
            min={0}
            max={24}
            step={0.5}
            value={[timeOfDay]}
            onValueChange={([v]) => onTimeOfDayChange(v ?? 15.5)}
          />
        </div>
      </div>
    </div>
  );
}
