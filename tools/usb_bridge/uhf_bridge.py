#!/usr/bin/env python3
"""Nhận dữ liệu thẻ từ app UHF qua Android Open Accessory.

stdout: mỗi dòng là một JSON từ máy quét.
stderr: log trạng thái kết nối.
stdin:  gõ start, stop hoặc status, mỗi lệnh một dòng.
"""
import argparse
import errno
import json
import queue
import sys
import threading
import time

import libusb_package
import usb.backend.libusb1
import usb.core
import usb.util

GOOGLE_VID = 0x18D1
ACCESSORY_PIDS = {0x2D00, 0x2D01}
ACCESSORY_INTERFACE = 0

AOA_GET_PROTOCOL = 51
AOA_SEND_STRING = 52
AOA_START = 53

# Phải khớp với res/xml/accessory_filter.xml trong app.
ACCESSORY_INFO = ("Ninety Eight", "UHF Bridge", "UHF RFID bridge", "1.0", "", "0001")

READ_SIZE = 16384
READ_TIMEOUT_MS = 200
WRITE_TIMEOUT_MS = 500
APP_PROBE_SECONDS = 3
IDLE_PROBE_SECONDS = 5
HANDSHAKE_RETRY_SECONDS = 5


def log(message):
    print(time.strftime("[%H:%M:%S]"), message, file=sys.stderr, flush=True)


def find_accessory(backend):
    for device in usb.core.find(find_all=True, backend=backend, idVendor=GOOGLE_VID):
        if device.idProduct in ACCESSORY_PIDS:
            return device
    return None


def find_android(backend, vendors):
    for vendor in vendors:
        device = usb.core.find(backend=backend, idVendor=vendor)
        if device is not None:
            return device
    return None


def handshake(device):
    version = device.ctrl_transfer(0xC0, AOA_GET_PROTOCOL, 0, 0, 2, timeout=2000)
    protocol = version[0] | version[1] << 8
    if protocol < 1:
        raise RuntimeError("thiết bị không hỗ trợ AOA")
    for index, value in enumerate(ACCESSORY_INFO):
        device.ctrl_transfer(0x40, AOA_SEND_STRING, 0, index, (value + "\0").encode(), timeout=2000)
    device.ctrl_transfer(0x40, AOA_START, 0, 0, None, timeout=2000)
    log(f"Đã bắt tay AOA (protocol {protocol}), chờ thiết bị kết nối lại")


class Session:
    """Một lần kết nối, kết thúc khi cáp bị rút hoặc USB lỗi."""

    def __init__(self, device, commands, auto_start):
        self.device = device
        self.commands = commands
        self.auto_start = auto_start
        self.buffer = b""
        self.app_ready = False
        self.scanning = None
        self.show_next_status = False
        self.last_received = 0.0
        self.last_probe = 0.0

    def run(self):
        usb.util.claim_interface(self.device, ACCESSORY_INTERFACE)
        interface = self.device.get_active_configuration()[(ACCESSORY_INTERFACE, 0)]
        self.ep_in, self.ep_out = self.find_endpoints(interface)
        log("Đã mở kết nối USB, chờ app UHF")
        try:
            while True:
                self.read_once()
                self.send_user_commands()
                self.probe_app()
        finally:
            usb.util.release_interface(self.device, ACCESSORY_INTERFACE)

    @staticmethod
    def find_endpoints(interface):
        direction = usb.util.endpoint_direction
        ep_in = next(e for e in interface if direction(e.bEndpointAddress) == usb.util.ENDPOINT_IN)
        ep_out = next(e for e in interface if direction(e.bEndpointAddress) == usb.util.ENDPOINT_OUT)
        return ep_in.bEndpointAddress, ep_out.bEndpointAddress

    def read_once(self):
        try:
            self.buffer += bytes(self.device.read(self.ep_in, READ_SIZE, timeout=READ_TIMEOUT_MS))
        except usb.core.USBTimeoutError:
            return
        while b"\n" in self.buffer:
            line, self.buffer = self.buffer.split(b"\n", 1)
            self.handle_line(line.decode("utf-8", "replace"))

    def handle_line(self, line):
        self.last_received = time.monotonic()
        if not self.app_ready:
            self.app_ready = True
            log("App UHF đã kết nối")
            if self.auto_start:
                self.write("start")
        try:
            message = json.loads(line)
        except ValueError:
            log(f"Bỏ qua dòng không hợp lệ: {line}")
            return
        if message.get("type") == "status" and not self.should_show_status(message):
            return
        print(line, flush=True)

    def should_show_status(self, message):
        changed = message.get("scanning") != self.scanning
        self.scanning = message.get("scanning")
        show = changed or self.show_next_status
        self.show_next_status = False
        return show

    def send_user_commands(self):
        while True:
            try:
                command = self.commands.get_nowait()
            except queue.Empty:
                return
            self.show_next_status = command == "status"
            if not self.write(command):
                log(f"Không gửi được '{command}': app UHF chưa mở")

    def probe_app(self):
        now = time.monotonic()
        interval = IDLE_PROBE_SECONDS if self.app_ready else APP_PROBE_SECONDS
        if now - max(self.last_received, self.last_probe) < interval:
            return
        self.last_probe = now
        if not self.write("status") and self.app_ready:
            self.app_ready = False
            self.scanning = None
            log("Mất kết nối với app UHF, chờ app mở lại")

    def write(self, command):
        try:
            self.device.write(self.ep_out, (command + "\n").encode(), timeout=WRITE_TIMEOUT_MS)
            return True
        except usb.core.USBTimeoutError:
            return False


def read_stdin(commands):
    for line in sys.stdin:
        command = line.strip()
        if command:
            commands.put(command)


def run(vendors, auto_start):
    backend = usb.backend.libusb1.get_backend(find_library=libusb_package.find_library)
    commands = queue.Queue()
    threading.Thread(target=read_stdin, args=(commands,), daemon=True).start()
    next_handshake = 0.0
    waiting = False
    port_busy = False
    while True:
        accessory = find_accessory(backend)
        if accessory is not None:
            waiting = False
            try:
                Session(accessory, commands, auto_start).run()
            except usb.core.USBError as error:
                if error.errno != errno.EACCES:
                    log(f"Kết nối USB đã đóng: {error}")
                elif not port_busy:
                    port_busy = True
                    log("Cổng USB đang bị chương trình khác giữ, có thể là một bản uhf_bridge khác")
            usb.util.dispose_resources(accessory)
            time.sleep(1)
            continue
        android = find_android(backend, vendors)
        if android is not None and time.monotonic() >= next_handshake:
            next_handshake = time.monotonic() + HANDSHAKE_RETRY_SECONDS
            try:
                handshake(android)
            except (usb.core.USBError, RuntimeError) as error:
                log(f"Bắt tay thất bại: {error}")
            usb.util.dispose_resources(android)
        elif android is None and not waiting:
            waiting = True
            log("Chờ cắm máy quét")
        time.sleep(1)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    parser.add_argument("--vendor", default="0e8d",
                        help="Vendor ID hex của máy quét, nhiều giá trị cách nhau bằng dấu phẩy")
    parser.add_argument("--auto-start", action="store_true", help="tự gửi start khi app kết nối")
    args = parser.parse_args()
    try:
        run([int(value, 16) for value in args.vendor.split(",")], args.auto_start)
    except KeyboardInterrupt:
        log("Đã thoát")


if __name__ == "__main__":
    main()
