import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export const RESERVATION_STATUSES = ['pending', 'confirmed', 'seated', 'completed', 'cancelled', 'no_show'] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export interface ReservationAttributes {
  id: string;
  restaurantId: string;
  tableId: string | null;
  customerName: string;
  customerPhone: string;
  partySize: number;
  reservationTime: Date;
  durationMinutes: number;
  status: ReservationStatus;
  specialRequests: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type ReservationCreationAttributes = Optional<
  ReservationAttributes,
  'id' | 'tableId' | 'durationMinutes' | 'status' | 'specialRequests'
>;

export class Reservation
  extends Model<ReservationAttributes, ReservationCreationAttributes>
  implements ReservationAttributes
{
  declare id: string;
  declare restaurantId: string;
  declare tableId: string | null;
  declare customerName: string;
  declare customerPhone: string;
  declare partySize: number;
  declare reservationTime: Date;
  declare durationMinutes: number;
  declare status: ReservationStatus;
  declare specialRequests: string | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initReservationModel(sequelize: Sequelize): typeof Reservation {
  Reservation.init(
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
      tableId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'table_id',
      },
      customerName: {
        type: DataTypes.STRING(150),
        allowNull: false,
        field: 'customer_name',
      },
      customerPhone: {
        type: DataTypes.STRING(30),
        allowNull: false,
        field: 'customer_phone',
      },
      partySize: {
        type: DataTypes.INTEGER,
        allowNull: false,
        field: 'party_size',
      },
      reservationTime: {
        type: DataTypes.DATE,
        allowNull: false,
        field: 'reservation_time',
      },
      durationMinutes: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 90,
        field: 'duration_minutes',
      },
      status: {
        type: DataTypes.ENUM(...RESERVATION_STATUSES),
        allowNull: false,
        defaultValue: 'pending',
      },
      specialRequests: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'special_requests',
      },
    },
    {
      sequelize,
      tableName: 'reservations',
      modelName: 'Reservation',
      underscored: true,
      timestamps: true,
    },
  );

  return Reservation;
}
