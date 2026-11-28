import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export interface RolePermissionAttributes {
  id: string;
  roleId: string;
  permissionId: string;
  createdAt?: Date;
  updatedAt?: Date;
}

type RolePermissionCreationAttributes = Optional<RolePermissionAttributes, 'id'>;

export class RolePermission
  extends Model<RolePermissionAttributes, RolePermissionCreationAttributes>
  implements RolePermissionAttributes
{
  declare id: string;
  declare roleId: string;
  declare permissionId: string;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initRolePermissionModel(sequelize: Sequelize): typeof RolePermission {
  RolePermission.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      roleId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'role_id',
      },
      permissionId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'permission_id',
      },
    },
    {
      sequelize,
      tableName: 'role_permissions',
      modelName: 'RolePermission',
      underscored: true,
      timestamps: true,
      indexes: [{ unique: true, fields: ['role_id', 'permission_id'] }],
    },
  );

  return RolePermission;
}
