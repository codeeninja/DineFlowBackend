import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export const OTP_PURPOSES = ['create_group', 'join_group'] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];

/**
 * A pending phone-OTP verification request for the group-ordering flow. No
 * TableSession/TableSessionParticipant row is created until verification
 * succeeds (see groupOrderService.ts) - this row is the only trace of a
 * never-completed attempt, and it naturally expires.
 */
export interface OtpVerificationAttributes {
  id: string;
  tableId: string;
  /** Set only for `join_group` requests - pins which active session this is for. */
  tableSessionId: string | null;
  name: string;
  phone: string;
  purpose: OtpPurpose;
  /** SHA-256 hash of the real, randomly generated code - never the raw code. */
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  lastSentAt: Date;
  consumedAt: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type OtpVerificationCreationAttributes = Optional<
  OtpVerificationAttributes,
  'id' | 'tableSessionId' | 'attempts' | 'lastSentAt' | 'consumedAt'
>;

export class OtpVerification
  extends Model<OtpVerificationAttributes, OtpVerificationCreationAttributes>
  implements OtpVerificationAttributes
{
  declare id: string;
  declare tableId: string;
  declare tableSessionId: string | null;
  declare name: string;
  declare phone: string;
  declare purpose: OtpPurpose;
  declare codeHash: string;
  declare expiresAt: Date;
  declare attempts: number;
  declare lastSentAt: Date;
  declare consumedAt: Date | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initOtpVerificationModel(sequelize: Sequelize): typeof OtpVerification {
  OtpVerification.init(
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
      tableSessionId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'table_session_id',
      },
      name: {
        type: DataTypes.STRING(150),
        allowNull: false,
      },
      phone: {
        type: DataTypes.STRING(20),
        allowNull: false,
      },
      purpose: {
        type: DataTypes.ENUM(...OTP_PURPOSES),
        allowNull: false,
      },
      codeHash: {
        type: DataTypes.STRING(64),
        allowNull: false,
        field: 'code_hash',
      },
      expiresAt: {
        type: DataTypes.DATE,
        allowNull: false,
        field: 'expires_at',
      },
      attempts: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      lastSentAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
        field: 'last_sent_at',
      },
      consumedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'consumed_at',
      },
    },
    {
      sequelize,
      tableName: 'otp_verifications',
      modelName: 'OtpVerification',
      underscored: true,
      timestamps: true,
    },
  );

  return OtpVerification;
}
