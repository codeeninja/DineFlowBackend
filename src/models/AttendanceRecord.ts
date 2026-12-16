import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

// Staff Attendance module - a simple, staff-initiated clock-in/clock-out
// system (NOT biometric/geofenced - that's hardware-dependent and out of
// scope). One row per (restaurant, staff user, calendar day) - see the
// unique index in the matching migration. `method` records who actually
// performed the clock action on this row: 'self' when the staff member (or
// whoever is logged in) clocked themselves in/out via the plain clock-in/
// clock-out endpoints, 'manager_override' when a manager used the `/mark`
// endpoint to set/correct someone's times by hand (in which case
// `markedByUserId` names that manager).
export const ATTENDANCE_METHODS = ['self', 'manager_override'] as const;
export type AttendanceMethod = (typeof ATTENDANCE_METHODS)[number];

export interface AttendanceRecordAttributes {
  id: string;
  restaurantId: string;
  userId: string;
  date: string;
  clockInAt: Date | null;
  clockOutAt: Date | null;
  method: AttendanceMethod;
  markedByUserId: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type AttendanceRecordCreationAttributes = Optional<
  AttendanceRecordAttributes,
  'id' | 'clockInAt' | 'clockOutAt' | 'method' | 'markedByUserId'
>;

export class AttendanceRecord
  extends Model<AttendanceRecordAttributes, AttendanceRecordCreationAttributes>
  implements AttendanceRecordAttributes
{
  declare id: string;
  declare restaurantId: string;
  declare userId: string;
  declare date: string;
  declare clockInAt: Date | null;
  declare clockOutAt: Date | null;
  declare method: AttendanceMethod;
  declare markedByUserId: string | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initAttendanceRecordModel(sequelize: Sequelize): typeof AttendanceRecord {
  AttendanceRecord.init(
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
      userId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'user_id',
      },
      date: {
        type: DataTypes.DATEONLY,
        allowNull: false,
      },
      clockInAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'clock_in_at',
      },
      clockOutAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'clock_out_at',
      },
      method: {
        type: DataTypes.ENUM(...ATTENDANCE_METHODS),
        allowNull: false,
        defaultValue: 'self',
      },
      markedByUserId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'marked_by_user_id',
      },
    },
    {
      sequelize,
      tableName: 'attendance_records',
      modelName: 'AttendanceRecord',
      underscored: true,
      timestamps: true,
      indexes: [{ unique: true, fields: ['restaurant_id', 'user_id', 'date'] }],
    },
  );

  return AttendanceRecord;
}
