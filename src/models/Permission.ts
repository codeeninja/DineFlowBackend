import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export interface PermissionAttributes {
  id: string;
  key: string;
  description: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type PermissionCreationAttributes = Optional<PermissionAttributes, 'id' | 'description'>;

export class Permission
  extends Model<PermissionAttributes, PermissionCreationAttributes>
  implements PermissionAttributes
{
  declare id: string;
  declare key: string;
  declare description: string | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initPermissionModel(sequelize: Sequelize): typeof Permission {
  Permission.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      key: {
        type: DataTypes.STRING(100),
        allowNull: false,
        unique: true,
      },
      description: {
        type: DataTypes.STRING(255),
        allowNull: true,
      },
    },
    {
      sequelize,
      tableName: 'permissions',
      modelName: 'Permission',
      underscored: true,
      timestamps: true,
    },
  );

  return Permission;
}
