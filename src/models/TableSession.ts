import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export const TABLE_SESSION_STATUSES = ['active', 'closed'] as const;
export type TableSessionStatus = (typeof TABLE_SESSION_STATUSES)[number];

export interface TableSessionAttributes {
  id: string;
  tableId: string;
  status: TableSessionStatus;
  openedAt: Date;
  closedAt: Date | null;
  openedBy: string | null;
  /**
   * Random secret handed to the browser/device that opened this session via
   * a customer QR scan (null for staff-opened sessions). Proves "this is the
   * same device that originally opened this table" so a second order on an
   * already-active table can be allowed when it's a continuation (same
   * device, same meal) and rejected when it's a different device scanning
   * (or photographing) the same physical QR code - see publicOrderService.ts.
   */
  guestToken: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type TableSessionCreationAttributes = Optional<
  TableSessionAttributes,
  'id' | 'status' | 'openedAt' | 'closedAt' | 'openedBy' | 'guestToken'
>;

export class TableSession
  extends Model<TableSessionAttributes, TableSessionCreationAttributes>
  implements TableSessionAttributes
{
  declare id: string;
  declare tableId: string;
  declare status: TableSessionStatus;
  declare openedAt: Date;
  declare closedAt: Date | null;
  declare openedBy: string | null;
  declare guestToken: string | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initTableSessionModel(sequelize: Sequelize): typeof TableSession {
  TableSession.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      tableId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'table_id',
      },
      status: {
        type: DataTypes.ENUM(...TABLE_SESSION_STATUSES),
        allowNull: false,
        defaultValue: 'active',
      },
      openedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
        field: 'opened_at',
      },
      closedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'closed_at',
      },
      openedBy: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'opened_by',
      },
      guestToken: {
        type: DataTypes.STRING(64),
        allowNull: true,
        unique: true,
        field: 'guest_token',
      },
    },
    {
      sequelize,
      tableName: 'table_sessions',
      modelName: 'TableSession',
      underscored: true,
      timestamps: true,
    },
  );

  return TableSession;
}
