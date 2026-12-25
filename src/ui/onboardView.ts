/** Name of the view on board (`hood` in the saved settings): cars with a modelled cabin offer the driver's seat (E2-S18 R1). */
import { CARS, type CarId } from '../vehicle/cars';

export function hasCabin(car: CarId): boolean {
  return CARS[car].driverEye !== null;
}

export function onboardLabel(car: CarId): string {
  return hasCabin(car) ? 'Conductor' : 'Capó';
}
