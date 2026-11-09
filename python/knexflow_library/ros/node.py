"""Native ROS 2 Node implementation using rclpy for KnexFlow.

Exposes standard ROS 2 topics:
    Publishes:
        /odom (nav_msgs/msg/Odometry)
        /range (sensor_msgs/msg/Range)
        /battery_state (sensor_msgs/msg/BatteryState)
        /diagnostics (diagnostic_msgs/msg/DiagnosticArray)
        /tf (tf2_ros TransformBroadcaster: odom -> base_footprint)
    Subscribes:
        /cmd_vel (geometry_msgs/msg/Twist)
"""

from __future__ import annotations

import sys
from typing import Any

from .bridge import BridgeConfig, KnexRosBridge
from .messages import Twist as PureTwist


class KnexRosNode:
    """ROS 2 Node wrapping KnexRosBridge.
    
    Instantiates an rclpy.node.Node if rclpy is installed.
    """

    def __init__(
        self,
        node_name: str = "knex_robot",
        config: BridgeConfig | None = None,
        transport: Any | None = None,
    ) -> None:
        try:
            import rclpy
            from rclpy.node import Node
            from geometry_msgs.msg import Twist as RclTwist
            from nav_msgs.msg import Odometry as RclOdometry
            from sensor_msgs.msg import BatteryState as RclBatteryState, Range as RclRange
            from diagnostic_msgs.msg import DiagnosticArray as RclDiagArray, DiagnosticStatus as RclDiagStatus, KeyValue as RclKeyValue
            from tf2_ros import TransformBroadcaster
            from geometry_msgs.msg import TransformStamped
        except ImportError as exc:
            raise ImportError(
                "ROS 2 Python client library 'rclpy' is not installed or not sourced. "
                "Ensure your ROS 2 environment is sourced (e.g. source /opt/ros/humble/setup.bash) "
                "or run the bridge in standalone mode without rclpy."
            ) from exc

        self.bridge = KnexRosBridge(transport=transport, config=config)
        self.node = Node(node_name)

        # Publishers
        self.pub_odom = self.node.create_publisher(RclOdometry, "odom", 10)
        self.pub_range = self.node.create_publisher(RclRange, "range", 10)
        self.pub_battery = self.node.create_publisher(RclBatteryState, "battery_state", 10)
        self.pub_diagnostics = self.node.create_publisher(RclDiagArray, "diagnostics", 10)
        self.tf_broadcaster = TransformBroadcaster(self.node)

        # Subscriber
        self.sub_cmd_vel = self.node.create_subscription(
            RclTwist, "cmd_vel", self._on_cmd_vel, 10
        )

        # Timer loop for bridge stepping and topic publishing
        timer_period = 1.0 / self.bridge.config.publish_rate_hz
        self.timer = self.node.create_timer(timer_period, self._on_timer)

    def _on_cmd_vel(self, msg: Any) -> None:
        twist = PureTwist.from_linear_angular(
            linear_x=float(msg.linear.x),
            angular_z=float(msg.angular.z),
        )
        self.bridge.set_cmd_vel(twist)

    def _on_timer(self) -> None:
        result = self.bridge.step()
        odom = result["odometry"]
        range_msg = result["range"]
        battery = result["battery"]
        diag = result["diagnostics"]

        # Publish Odometry
        try:
            from nav_msgs.msg import Odometry as RclOdometry
            from sensor_msgs.msg import BatteryState as RclBatteryState, Range as RclRange
            from diagnostic_msgs.msg import DiagnosticArray as RclDiagArray, DiagnosticStatus as RclDiagStatus, KeyValue as RclKeyValue
            from geometry_msgs.msg import TransformStamped

            r_odom = RclOdometry()
            r_odom.header.stamp = self.node.get_clock().now().to_msg()
            r_odom.header.frame_id = odom.header.frame_id
            r_odom.child_frame_id = odom.child_frame_id
            r_odom.pose.pose.position.x = odom.pose.pose.position.x
            r_odom.pose.pose.position.y = odom.pose.pose.position.y
            r_odom.pose.pose.position.z = odom.pose.pose.position.z
            r_odom.pose.pose.orientation.x = odom.pose.pose.orientation.x
            r_odom.pose.pose.orientation.y = odom.pose.pose.orientation.y
            r_odom.pose.pose.orientation.z = odom.pose.pose.orientation.z
            r_odom.pose.pose.orientation.w = odom.pose.pose.orientation.w
            r_odom.twist.twist.linear.x = odom.twist.twist.linear.x
            r_odom.twist.twist.angular.z = odom.twist.twist.angular.z
            self.pub_odom.publish(r_odom)

            # Broadcast TF odom -> base_footprint
            t = TransformStamped()
            t.header.stamp = r_odom.header.stamp
            t.header.frame_id = odom.header.frame_id
            t.child_frame_id = odom.child_frame_id
            t.transform.translation.x = odom.pose.pose.position.x
            t.transform.translation.y = odom.pose.pose.position.y
            t.transform.translation.z = 0.0
            t.transform.rotation = r_odom.pose.pose.orientation
            self.tf_broadcaster.sendTransform(t)

            # Publish Range
            r_range = RclRange()
            r_range.header.stamp = r_odom.header.stamp
            r_range.header.frame_id = range_msg.header.frame_id
            r_range.radiation_type = range_msg.radiation_type
            r_range.field_of_view = range_msg.field_of_view
            r_range.min_range = range_msg.min_range
            r_range.max_range = range_msg.max_range
            r_range.range = range_msg.range
            self.pub_range.publish(r_range)

            # Publish Battery
            r_bat = RclBatteryState()
            r_bat.header.stamp = r_odom.header.stamp
            r_bat.header.frame_id = battery.header.frame_id
            r_bat.voltage = battery.voltage
            r_bat.percentage = battery.percentage
            r_bat.power_supply_status = battery.power_supply_status
            self.pub_battery.publish(r_bat)

            # Publish Diagnostics
            r_diag = RclDiagArray()
            r_diag.header.stamp = r_odom.header.stamp
            for st in diag.status:
                s = RclDiagStatus()
                s.level = st.level
                s.name = st.name
                s.message = st.message
                s.hardware_id = st.hardware_id
                s.values = [RclKeyValue(key=kv.key, value=kv.value) for kv in st.values]
                r_diag.status.append(s)
            self.pub_diagnostics.publish(r_diag)
        except Exception as e:
            self.node.get_logger().warn(f"Publish error: {e}")

    def spin(self) -> None:
        """Run the node event loop."""
        import rclpy
        try:
            rclpy.spin(self.node)
        finally:
            self.node.destroy_node()
