"""Copy an APK zip and add classes.dex at its root without changing
compression of existing entries (resources.arsc must stay stored)."""
import sys
import zipfile


def main() -> None:
    src, out, dex = sys.argv[1:4]
    with zipfile.ZipFile(src) as zin, zipfile.ZipFile(out, "w") as zout:
        for info in zin.infolist():
            clone = zipfile.ZipInfo(info.filename, date_time=info.date_time)
            clone.compress_type = info.compress_type
            clone.external_attr = info.external_attr
            clone.internal_attr = info.internal_attr
            clone.create_system = info.create_system
            zout.writestr(clone, zin.read(info.filename))
        zout.write(dex, "classes.dex", compress_type=zipfile.ZIP_DEFLATED)
    print(f"Added classes.dex -> {out}")


if __name__ == "__main__":
    main()
