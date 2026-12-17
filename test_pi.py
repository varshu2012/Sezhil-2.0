import unittest
from unittest.mock import patch
import threading
import http.client
import pi

class PiTests(unittest.TestCase):
    def test_mapping(self):
        self.assertEqual(pi.regions('B1V2P3')[0]['id'],'B1V2P3')
        self.assertEqual(len(pi.regions('B1V2P3:0,0,.5,1;B1V2P4:.5,0,.5,1')),2)
        for bad in ['B1','B1V1P2;B1V1P3','B1V1P1:0,.5,1,1','B1V1P1:0,0,.5,1;B1V1P1:.5,0,.5,1']:
            with self.assertRaises(ValueError):
                pi.regions(bad)
    def test_camera(self):
        with patch('pi.subprocess.run') as run:
            run.return_value.stdout=b'\xff\xd8ok'
            self.assertEqual(pi.capture(),b'\xff\xd8ok')
            self.assertIn('--autofocus-on-capture',run.call_args.args[0])
            self.assertEqual(run.call_args.args[0][-1],'-')
    def test_loopback(self):
        with pi.http.server.ThreadingHTTPServer(('127.0.0.1',0),pi.Display) as server:
            server.plants=pi.regions('B1V1P2')
            thread=threading.Thread(target=server.serve_forever,daemon=True)
            thread.start()
            try:
                def request(method,path,headers={}):
                    with_conn=http.client.HTTPConnection(*server.server_address,timeout=5)
                    with_conn.request(method,path,headers={'Host':pi.HOST,**headers})
                    res=with_conn.getresponse()
                    res.read()
                    with_conn.close()
                    return res.status
                self.assertEqual(request('GET','/image.html'),200)
                self.assertEqual(request('GET','/device'),200)
                self.assertEqual(request('GET','/../pi.py'),404)
                self.assertEqual(request('POST','/capture'),403)
                with patch('pi.capture',return_value=b'\xff\xd8test'):
                    self.assertEqual(request('POST','/capture',{'Origin':'http://'+pi.HOST,'X-Sezhil':'capture'}),200)
            finally:
                server.shutdown()
                thread.join()

if __name__=='__main__':
    unittest.main()
