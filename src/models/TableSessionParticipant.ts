import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

/**
 * One row per verified person at a table's active group order. Replaces the
 * single per-session `guestToken` concept that used to live on TableSession:
 * every participant gets their OWN random secret token, so a second
 * legitimate person at the SAME table can order from their own phone,
 * instead of only the single device that opened the session. See
 * server/src/services/groupOrderService.ts.
 */
export interface TableSessionParticipantAttributes {
  id: string;
  tableSessionId: string;
  name: string;
  /** Null for a "quick order" participant (no phone/OTP - see quickJoinOrStart). */
  phone: string | null;
  /**
   * Set once this person is considered verified: either a real OTP they
   * entered, or immediately at creation for a "quick order" participant,
   * whose verification IS simply having scanned this table's own physical
   * QR code (the original guestToken trust model, preserved as the default,
   * frictionless path - OTP is only for the optional group-invite flow).
   */
  phoneVerifiedAt: Date | null;
  /**
   * Random secret handed back ONLY to this participant's own device -
   * required to place an order against this session and to join its
   * real-time room. Never exposed to other participants.
   */
  participantToken: string;
  /** The first participant to verify for a session - created the group. */
  isGroupOwner: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

type TableSessionParticipantCreationAttributes = Optional<
  TableSessionParticipantAttributes,
  'id' | 'phoneVerifiedAt' | 'isGroupOwner'
>;

export class TableSessionParticipant
  extends Model<TableSessionParticipantAttributes, TableSessionParticipantCreationAttributes>
  implements TableSessionParticipantAttributes
{
  declare id: string;
  declare tableSessionId: string;
  declare name: string;
  declare phone: string | null;
  declare phoneVerifiedAt: Date | null;
  declare participantToken: string;
  declare isGroupOwner: boolean;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initTableSessionParticipantModel(sequelize: Sequelize): typeof TableSessionParticipant {
  TableSessionParticipant.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      tableSessionId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'table_session_id',
      },
      name: {
        type: DataTypes.STRING(150),
        allowNull: false,
      },
      phone: {
        type: DataTypes.STRING(20),
        allowNull: true,
      },
      phoneVerifiedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'phone_verified_at',
      },
      participantToken: {
        type: DataTypes.STRING(64),
        allowNull: false,
        unique: true,
        field: 'participant_token',
      },
      isGroupOwner: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        field: 'is_group_owner',
      },
    },
    {
      sequelize,
      tableName: 'table_session_participants',
      modelName: 'TableSessionParticipant',
      underscored: true,
      timestamps: true,
    },
  );

  return TableSessionParticipant;
}
