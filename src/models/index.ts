import { sequelize } from '../config/database';
import { initRoleModel, Role } from './Role';
import { initPermissionModel, Permission } from './Permission';
import { initRolePermissionModel, RolePermission } from './RolePermission';
import { initUserModel, User } from './User';
import { initRestaurantModel, Restaurant } from './Restaurant';
import { initRestaurantBranchModel, RestaurantBranch } from './RestaurantBranch';
import { initRestaurantUserModel, RestaurantUser } from './RestaurantUser';
import { initCategoryModel, Category } from './Category';
import { initMenuItemModel, MenuItem } from './MenuItem';
import { initMenuItemVariantModel, MenuItemVariant } from './MenuItemVariant';
import { initMenuItemAddonModel, MenuItemAddon } from './MenuItemAddon';
import { initFloorModel, Floor } from './Floor';
import { initRestaurantTableModel, RestaurantTable } from './RestaurantTable';
import { initTableSessionModel, TableSession } from './TableSession';
import { initReservationModel, Reservation } from './Reservation';
import { initCustomerModel, Customer } from './Customer';
import { initOrderModel, Order } from './Order';
import { initOrderItemModel, OrderItem } from './OrderItem';
import { initOrderItemAddonModel, OrderItemAddon } from './OrderItemAddon';
import { initRefreshTokenModel, RefreshToken } from './RefreshToken';
import { initCustomerFeedbackModel, CustomerFeedback } from './CustomerFeedback';
import { initLoyaltyLedgerModel, LoyaltyLedger } from './LoyaltyLedger';

initRoleModel(sequelize);
initPermissionModel(sequelize);
initRolePermissionModel(sequelize);
initUserModel(sequelize);
initRestaurantModel(sequelize);
initRestaurantBranchModel(sequelize);
initRestaurantUserModel(sequelize);
initCategoryModel(sequelize);
initMenuItemModel(sequelize);
initMenuItemVariantModel(sequelize);
initMenuItemAddonModel(sequelize);
initFloorModel(sequelize);
initRestaurantTableModel(sequelize);
initTableSessionModel(sequelize);
initReservationModel(sequelize);
initCustomerModel(sequelize);
initOrderModel(sequelize);
initOrderItemModel(sequelize);
initOrderItemAddonModel(sequelize);
initRefreshTokenModel(sequelize);
initCustomerFeedbackModel(sequelize);
initLoyaltyLedgerModel(sequelize);

// Role <-> Permission (many-to-many via RolePermission)
Role.belongsToMany(Permission, {
  through: RolePermission,
  foreignKey: 'roleId',
  otherKey: 'permissionId',
  as: 'permissions',
});
Permission.belongsToMany(Role, {
  through: RolePermission,
  foreignKey: 'permissionId',
  otherKey: 'roleId',
  as: 'roles',
});

// Restaurant -> Branches
Restaurant.hasMany(RestaurantBranch, { foreignKey: 'restaurantId', as: 'branches' });
RestaurantBranch.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

// Restaurant <-> User via RestaurantUser
Restaurant.hasMany(RestaurantUser, { foreignKey: 'restaurantId', as: 'restaurantUsers' });
RestaurantUser.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

User.hasMany(RestaurantUser, { foreignKey: 'userId', as: 'restaurantMemberships' });
RestaurantUser.belongsTo(User, { foreignKey: 'userId', as: 'user' });

Role.hasMany(RestaurantUser, { foreignKey: 'roleId', as: 'restaurantUsers' });
RestaurantUser.belongsTo(Role, { foreignKey: 'roleId', as: 'role' });

// Restaurant -> Categories -> MenuItems -> Variants/Addons
Restaurant.hasMany(Category, { foreignKey: 'restaurantId', as: 'categories' });
Category.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

Restaurant.hasMany(MenuItem, { foreignKey: 'restaurantId', as: 'menuItems' });
MenuItem.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

Category.hasMany(MenuItem, { foreignKey: 'categoryId', as: 'menuItems' });
MenuItem.belongsTo(Category, { foreignKey: 'categoryId', as: 'category' });

MenuItem.hasMany(MenuItemVariant, { foreignKey: 'menuItemId', as: 'variants' });
MenuItemVariant.belongsTo(MenuItem, { foreignKey: 'menuItemId', as: 'menuItem' });

MenuItem.hasMany(MenuItemAddon, { foreignKey: 'menuItemId', as: 'addons' });
MenuItemAddon.belongsTo(MenuItem, { foreignKey: 'menuItemId', as: 'menuItem' });

// Restaurant -> Floors -> Tables -> Sessions; Restaurant -> Tables -> Reservations
Restaurant.hasMany(Floor, { foreignKey: 'restaurantId', as: 'floors' });
Floor.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

Restaurant.hasMany(RestaurantTable, { foreignKey: 'restaurantId', as: 'tables' });
RestaurantTable.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

Floor.hasMany(RestaurantTable, { foreignKey: 'floorId', as: 'tables' });
RestaurantTable.belongsTo(Floor, { foreignKey: 'floorId', as: 'floor' });

RestaurantTable.hasMany(TableSession, { foreignKey: 'tableId', as: 'sessions' });
TableSession.belongsTo(RestaurantTable, { foreignKey: 'tableId', as: 'table' });

User.hasMany(TableSession, { foreignKey: 'openedBy', as: 'openedTableSessions' });
TableSession.belongsTo(User, { foreignKey: 'openedBy', as: 'openedByUser' });

Restaurant.hasMany(Reservation, { foreignKey: 'restaurantId', as: 'reservations' });
Reservation.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

RestaurantTable.hasMany(Reservation, { foreignKey: 'tableId', as: 'reservations' });
Reservation.belongsTo(RestaurantTable, { foreignKey: 'tableId', as: 'table' });

// Restaurant -> Customers (repeat-customer lookup by phone, scoped per restaurant)
Restaurant.hasMany(Customer, { foreignKey: 'restaurantId', as: 'customers' });
Customer.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

// Customer CRM: feedback/ratings (per customer and optionally per order) and
// the loyalty-points award ledger (one row per order that has ever accrued
// points - see server/src/services/{customerService,loyaltyService}.ts).
Restaurant.hasMany(CustomerFeedback, { foreignKey: 'restaurantId', as: 'customerFeedback' });
CustomerFeedback.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

Customer.hasMany(CustomerFeedback, { foreignKey: 'customerId', as: 'feedback' });
CustomerFeedback.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });

Customer.hasMany(LoyaltyLedger, { foreignKey: 'customerId', as: 'loyaltyEntries' });
LoyaltyLedger.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });

// Orders & order items (see server/src/services/orderService.ts for the
// business logic that creates/transitions these).
Restaurant.hasMany(Order, { foreignKey: 'restaurantId', as: 'orders' });
Order.belongsTo(Restaurant, { foreignKey: 'restaurantId', as: 'restaurant' });

RestaurantBranch.hasMany(Order, { foreignKey: 'branchId', as: 'orders' });
Order.belongsTo(RestaurantBranch, { foreignKey: 'branchId', as: 'branch' });

RestaurantTable.hasMany(Order, { foreignKey: 'tableId', as: 'orders' });
Order.belongsTo(RestaurantTable, { foreignKey: 'tableId', as: 'table' });

TableSession.hasMany(Order, { foreignKey: 'tableSessionId', as: 'orders' });
Order.belongsTo(TableSession, { foreignKey: 'tableSessionId', as: 'tableSession' });

Customer.hasMany(Order, { foreignKey: 'customerId', as: 'orders' });
Order.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });

User.hasMany(Order, { foreignKey: 'createdByUserId', as: 'createdOrders' });
Order.belongsTo(User, { foreignKey: 'createdByUserId', as: 'createdByUser' });

Order.hasMany(CustomerFeedback, { foreignKey: 'orderId', as: 'feedback' });
CustomerFeedback.belongsTo(Order, { foreignKey: 'orderId', as: 'order' });

Order.hasOne(LoyaltyLedger, { foreignKey: 'orderId', as: 'loyaltyEntry' });
LoyaltyLedger.belongsTo(Order, { foreignKey: 'orderId', as: 'order' });

Order.hasMany(OrderItem, { foreignKey: 'orderId', as: 'items' });
OrderItem.belongsTo(Order, { foreignKey: 'orderId', as: 'order' });

MenuItem.hasMany(OrderItem, { foreignKey: 'menuItemId', as: 'orderItems' });
OrderItem.belongsTo(MenuItem, { foreignKey: 'menuItemId', as: 'menuItem' });

MenuItemVariant.hasMany(OrderItem, { foreignKey: 'variantId', as: 'orderItems' });
OrderItem.belongsTo(MenuItemVariant, { foreignKey: 'variantId', as: 'variant' });

OrderItem.hasMany(OrderItemAddon, { foreignKey: 'orderItemId', as: 'addons' });
OrderItemAddon.belongsTo(OrderItem, { foreignKey: 'orderItemId', as: 'orderItem' });

MenuItemAddon.hasMany(OrderItemAddon, { foreignKey: 'addonId', as: 'orderItemAddons' });
OrderItemAddon.belongsTo(MenuItemAddon, { foreignKey: 'addonId', as: 'addon' });

// A user can have many concurrent sessions (one refresh-token row each).
User.hasMany(RefreshToken, { foreignKey: 'userId', as: 'refreshTokens' });
RefreshToken.belongsTo(User, { foreignKey: 'userId', as: 'user' });

export {
  sequelize,
  Role,
  Permission,
  RolePermission,
  User,
  Restaurant,
  RestaurantBranch,
  RestaurantUser,
  Category,
  MenuItem,
  MenuItemVariant,
  MenuItemAddon,
  Floor,
  RestaurantTable,
  TableSession,
  Reservation,
  Customer,
  Order,
  OrderItem,
  OrderItemAddon,
  RefreshToken,
  CustomerFeedback,
  LoyaltyLedger,
};
