import type { FluidId, MachineKind } from './types-enums';
import type { PortRole } from './types';

export interface ModuleDefLike {
  id: string;
  kind: MachineKind;
  name: string;
  size: [number, number];
  massKg: number;
  portRole: PortRole;
  powerPort?: [number, number];
  demandKW?: number;
  priority?: number;
  tank?: { fluid: FluidId; capacityKg: number; initKg?: number; portCell?: [number, number] };
  battery?: {
    capacityKWh: number;
    maxChargeKW: number;
    maxDischargeKW: number;
    roundTrip: number;
    initSocKWh?: number;
  };
  breaker?: { ratingKW: number; tripTimeS: number };
  conductive?: boolean;
  thermal?: { capacityJK: number; warnC?: number; derateC?: number; maxC?: number };
  desc?: string;
}

export type { ChassisDef } from './types';
