import { Floor, RestaurantTable } from '../models';
import { ApiError } from '../utils/ApiError';
import type { CreateFloorInput, UpdateFloorInput } from '../validation/tableSchemas';

export async function listFloors(restaurantId: string) {
  const floors = await Floor.findAll({
    where: { restaurantId },
    order: [
      ['displayOrder', 'ASC'],
      ['createdAt', 'ASC'],
    ],
  });
  return floors;
}

export async function createFloor(restaurantId: string, input: CreateFloorInput) {
  const floor = await Floor.create({
    restaurantId,
    name: input.name,
    displayOrder: input.displayOrder ?? 0,
  });
  return floor;
}

async function findFloorOrThrow(restaurantId: string, floorId: string): Promise<Floor> {
  const floor = await Floor.findOne({ where: { id: floorId, restaurantId } });
  if (!floor) {
    throw ApiError.notFound('Floor not found');
  }
  return floor;
}

export async function updateFloor(restaurantId: string, floorId: string, input: UpdateFloorInput) {
  const floor = await findFloorOrThrow(restaurantId, floorId);
  if (input.name !== undefined) floor.name = input.name;
  if (input.displayOrder !== undefined) floor.displayOrder = input.displayOrder;
  await floor.save();
  return floor;
}

export async function deleteFloor(restaurantId: string, floorId: string): Promise<void> {
  const floor = await findFloorOrThrow(restaurantId, floorId);

  const tableCount = await RestaurantTable.count({ where: { floorId: floor.id } });
  if (tableCount > 0) {
    throw ApiError.conflict('Cannot delete a floor that still has tables. Move or delete its tables first.');
  }

  await floor.destroy();
}
