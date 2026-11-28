import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export interface UserAttributes {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  isActive: boolean;
  isSuperAdmin: boolean;
  passwordResetTokenHash: string | null;
  passwordResetExpiresAt: Date | null;
  refreshTokenHash: string | null;
  refreshTokenExpiresAt: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type UserCreationAttributes = Optional<
  UserAttributes,
  | 'id'
  | 'isActive'
  | 'isSuperAdmin'
  | 'passwordResetTokenHash'
  | 'passwordResetExpiresAt'
  | 'refreshTokenHash'
  | 'refreshTokenExpiresAt'
>;

export class User extends Model<UserAttributes, UserCreationAttributes> implements UserAttributes {
  declare id: string;
  declare name: string;
  declare email: string;
  declare passwordHash: string;
  declare isActive: boolean;
  declare isSuperAdmin: boolean;
  declare passwordResetTokenHash: string | null;
  declare passwordResetExpiresAt: Date | null;
  declare refreshTokenHash: string | null;
  declare refreshTokenExpiresAt: Date | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;

  toSafeJSON() {
    return {
      id: this.id,
      name: this.name,
      email: this.email,
      isActive: this.isActive,
      isSuperAdmin: this.isSuperAdmin,
      createdAt: this.createdAt,
    };
  }
}

export function initUserModel(sequelize: Sequelize): typeof User {
  User.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      name: {
        type: DataTypes.STRING(150),
        allowNull: false,
      },
      email: {
        type: DataTypes.STRING(255),
        allowNull: false,
        unique: true,
        validate: { isEmail: true },
        set(value: string) {
          this.setDataValue('email', value.trim().toLowerCase());
        },
      },
      passwordHash: {
        type: DataTypes.STRING(255),
        allowNull: false,
        field: 'password_hash',
      },
      isActive: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'is_active',
      },
      isSuperAdmin: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        field: 'is_super_admin',
      },
      passwordResetTokenHash: {
        type: DataTypes.STRING(255),
        allowNull: true,
        field: 'password_reset_token_hash',
      },
      passwordResetExpiresAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'password_reset_expires_at',
      },
      refreshTokenHash: {
        type: DataTypes.STRING(255),
        allowNull: true,
        field: 'refresh_token_hash',
      },
      refreshTokenExpiresAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'refresh_token_expires_at',
      },
    },
    {
      sequelize,
      tableName: 'users',
      modelName: 'User',
      underscored: true,
      timestamps: true,
    },
  );

  return User;
}
