import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export interface FloorAttributes {
  id: string;
  restaurantId: string;
  name: string;
  displayOrder: number;
  createdAt?: Date;
  updatedAt?: Date;
}

type FloorCreationAttributes = Optional<FloorAttributes, 'id' | 'displayOrder'>;

export class Floor extends Model<FloorAttributes, FloorCreationAttributes> implements FloorAttributes {
  declare id: string;
  declare restaurantId: string;
  declare name: string;
  declare displayOrder: number;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initFloorModel(sequelize: Sequelize): typeof Floor {
  Floor.init(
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
      name: {
        type: DataTypes.STRING(100),
        allowNull: false,
      },
      displayOrder: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
        field: 'display_order',
      },
    },
    {
      sequelize,
      tableName: 'floors',
      modelName: 'Floor',
      underscored: true,
      timestamps: true,
    },
  );

  return Floor;
}
