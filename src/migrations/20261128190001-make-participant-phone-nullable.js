'use strict';

/**
 * Supports "quick order" (scan and order immediately, no name/phone/OTP
 * needed) alongside the existing OTP-verified "Invite & Create Group" flow -
 * a quick participant has no phone on file at all, verified instead by the
 * simple fact of having scanned this table's own physical QR code (the same
 * trust model the original guestToken mechanism used). See
 * groupOrderService.ts's `quickJoinOrStart`.
 */

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.changeColumn('table_session_participants', 'phone', {
      type: Sequelize.STRING(20),
      allowNull: true,
    });
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.changeColumn('table_session_participants', 'phone', {
      type: Sequelize.STRING(20),
      allowNull: false,
    });
  },
};
