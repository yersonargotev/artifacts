// Prototype: three navigation variants of read mode on a phone, switchable via ?variant=A|B|C. Throwaway, mock data only.
// open, details, snap, and list set a starting state so a deep link can show a reader, a sheet, or the list without taps.
import { useLocalSearchParams } from 'expo-router';
import { PrototypeSwitcher, variants, type VariantKey } from '../src/prototype/shared.tsx';
import { VariantA } from '../src/prototype/variant-a.tsx';
import { VariantB } from '../src/prototype/variant-b.tsx';
import { VariantC } from '../src/prototype/variant-c.tsx';

export default function PrototypeRead() {
  const params = useLocalSearchParams<{ variant?: string; open?: string; details?: string; snap?: string; list?: string }>();
  const variant: VariantKey = variants.find((entry) => entry.key === params.variant)?.key ?? 'A';
  return (
    <>
      {variant === 'A' && <VariantA open={params.open === undefined ? undefined : Number(params.open)} details={params.details === '1'} />}
      {variant === 'B' && <VariantB snap={params.snap === 'half' || params.snap === 'full' ? params.snap : 'collapsed'} />}
      {variant === 'C' && <VariantC list={params.list === '1'} />}
      <PrototypeSwitcher current={variant} />
    </>
  );
}
