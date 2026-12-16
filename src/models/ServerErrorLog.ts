import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export interface ServerErrorLogAttributes {
  id: string;
  restaurantId: string | null;
  method: string;
  path: string;
  statusCode: number;
  errorType: string;
  message: string;
  stack: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type ServerErrorLogCreationAttributes = Optional<ServerErrorLogAttributes, 'id' | 'restaurantId' | 'stack'>;

/**
 * Persisted record of a server-side error caught by the global error handler
 * (see middleware/errorHandler.ts) - gives admins real visibility into
 * backend failures instead of them only ever reaching a console that nobody
 * is tailing. `restaurantId` is nullable because plenty of errors happen
 * before a restaurant/tenant is even resolved (e.g. an auth failure on
 * login, or a malformed request to a route that never reaches
 * `loadRestaurantContext`).
 */
export class ServerErrorLog
  extends Model<ServerErrorLogAttributes, ServerErrorLogCreationAttributes>
  implements ServerErrorLogAttributes
{
  declare id: string;
  declare restaurantId: string | null;
  declare method: string;
  declare path: string;
  declare statusCode: number;
  declare errorType: string;
  declare message: string;
  declare stack: string | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initServerErrorLogModel(sequelize: Sequelize): typeof ServerErrorLog {
  ServerErrorLog.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      restaurantId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'restaurant_id',
      },
      method: {
        type: DataTypes.STRING(10),
        allowNull: false,
      },
      path: {
        type: DataTypes.STRING(500),
        allowNull: false,
      },
      statusCode: {
        type: DataTypes.INTEGER,
        allowNull: false,
        field: 'status_code',
      },
      errorType: {
        type: DataTypes.STRING(150),
        allowNull: false,
        field: 'error_type',
      },
      message: {
        type: DataTypes.TEXT,
        allowNull: false,
      },
      stack: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
    },
    {
      sequelize,
      tableName: 'server_error_logs',
      modelName: 'ServerErrorLog',
      underscored: true,
      timestamps: true,
    },
  );

  return ServerErrorLog;
}
