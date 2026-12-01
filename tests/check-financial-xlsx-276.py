import sys, zipfile, xml.etree.ElementTree as ET
with zipfile.ZipFile(sys.argv[1]) as book:
    assert book.testzip() is None, 'Invalid ZIP CRC'
    for name in book.namelist():
        if name.endswith(('.xml', '.rels')):
            ET.fromstring(book.read(name))
    ns = {'s':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
    sheet = ET.fromstring(book.read('xl/worksheets/sheet1.xml'))
    assert sheet.find('.//s:c[@r="A2"]', ns).attrib.get('s') == '1'
    assert sheet.find('.//s:c[@r="B2"]/s:v', ns).text == '123'
    assert sheet.find('.//s:f', ns) is None, 'Unexpected executable spreadsheet formula'
print('PASS actual XLSX ZIP/CRC, every OOXML part, numeric date/amount and inert formula-like text')
