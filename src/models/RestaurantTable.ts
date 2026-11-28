import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export const TABLE_STATUSES = ['available', 'reserved', 'occupied', 'awaiting_cleaning', 'out_of_service'] as const;
export type TableStatus = (typeof TABLE_STATUSES)[number];

export interface RestaurantTableAttributes {
  id: string;
  restaurantId: string;
  floorId: string;
  tableNumber: string;
  capacity: number;
  status: TableStatus;
  qrToken: string;
  createdAt?: Date;
  updatedAt?: Date;
}

type RestaurantTableCreationAttributes = Optional<RestaurantTableAttributes, 'id' | 'status'>;

export class RestaurantTable
  extends Model<RestaurantTableAttributes, RestaurantTableCreationAttributes>
  implements RestaurantTableAttributes
{
  declare id: string;
  declare restaurantId: string;
  declare floorId: string;
  declare tableNumber: string;
  declare capacity: number;
  declare status: TableStatus;
  declare qrToken: string;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initRestaurantTableModel(sequelize: Sequelize): typeof RestaurantTable {
  RestaurantTable.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      restaurantId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'restaurant_id',
      },
      floorId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'floor_id',
      },
      tableNumber: {
        type: DataTypes.STRING(50),
        allowNull: false,
        field: 'table_number',
      },
      capacity: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
      status: {
        type: DataTypes.ENUM(...TABLE_STATUSES),
        allowNull: false,
        defaultValue: 'available',
      },
      qrToken: {
        type: DataTypes.STRING(128),
        allowNull: false,
        unique: true,
        field: 'qr_token',
      },
    },
    {
      sequelize,
      tableName: 'restaurant_tables',
      modelName: 'RestaurantTable',
      underscored: true,
      timestamps: true,
      indexes: [{ unique: true, fields: ['restaurant_id', 'table_number'] }],
    },
  );

  return RestaurantTable;
}
