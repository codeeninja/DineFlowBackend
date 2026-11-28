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
   * Short, human-typeable code (e.g. "7F2KQD") for this table's group order,
   * set only for sessions opened via the group-ordering flow
   * (groupOrderService.ts's `verifyCreateGroup`) - null for staff-opened
   * sessions and reservation seatings. Unique only while `status` is
   * `active` (enforced by the partial unique index
   * `table_sessions_active_group_code`); free to be reused by a later,
   * unrelated session once this one closes.
   */
  groupCode: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type TableSessionCreationAttributes = Optional<
  TableSessionAttributes,
  'id' | 'status' | 'openedAt' | 'closedAt' | 'openedBy' | 'groupCode'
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
  declare groupCode: string | null;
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
      groupCode: {
        type: DataTypes.STRING(6),
        allowNull: true,
        field: 'group_code',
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
