package com.example.uhf.usb;

/**
 * Gửi tới mọi kênh đang kết nối.
 */
public class LinkGroup extends ScannerLink {

    private final ScannerLink[] links;

    public LinkGroup(ScannerLink... links) {
        this.links = links;
    }

    @Override
    public boolean isConnected() {
        for (ScannerLink link : links) {
            if (link.isConnected()) {
                return true;
            }
        }
        return false;
    }

    @Override
    protected void sendTagLine(String epc, String line) {
        for (ScannerLink link : links) {
            if (link.isConnected()) {
                link.sendTagLine(epc, line);
            }
        }
    }

    @Override
    protected void sendLine(String line) {
        for (ScannerLink link : links) {
            if (link.isConnected()) {
                link.sendLine(line);
            }
        }
    }
}
